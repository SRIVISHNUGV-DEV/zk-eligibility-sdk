import { ethers } from "ethers";
import type { Provider } from "./types";
import { archiveStateError, isArchiveStateError } from "./rpcErrors";

const SUPPORTED_CHAINS: Record<number, string> = {
  1: "mainnet",
  137: "polygon-mainnet",
  42161: "arbitrum-mainnet",
};

const TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");
const TRANSFER_SINGLE_TOPIC = ethers.id(
  "TransferSingle(address,address,address,uint256,uint256)"
);
const TRANSFER_BATCH_TOPIC = ethers.id(
  "TransferBatch(address,address,address,uint256[],uint256[])"
);

export interface InfuraOptions {
  apiKey?: string;
  fetchFn?: typeof fetch;
  rpcUrl?: string;
  /** First block scanned for token transfers. Default 0 (genesis);
   *  set to the token deployment block to bound the scan. Falls back
   *  to INFURA_TOKEN_SCAN_FROM_BLOCK. */
  tokenScanFromBlock?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isValidAddress(address: unknown): address is string {
  return typeof address === "string" && ethers.isAddress(address);
}

export function createInfuraProvider(options: InfuraOptions = {}): Provider {
  const fetchFn = options.fetchFn ?? fetch;

  function rpcUrl(chainId: number = 1): string {
    if (options.rpcUrl) return options.rpcUrl;
    if (!Number.isInteger(chainId) || chainId <= 0) {
      throw new Error(`Invalid chain ID: ${String(chainId)}`);
    }
    const network = SUPPORTED_CHAINS[chainId];
    if (!network) throw new Error(`Unsupported chain ID: ${chainId}`);
    const key = options.apiKey ?? process.env.INFURA_API_KEY;
    if (!key || key.includes("your_infura_api_key") || key.length < 8) {
      throw new Error("INFURA_API_KEY not set in environment variables");
    }
    return `https://${network}.infura.io/v3/${key}`;
  }

  async function rpc(chainId: number, method: string, params: unknown[]): Promise<any> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetchFn(rpcUrl(chainId), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        if (res.status === 429 || res.status >= 500) {
          lastErr = new Error(`HTTP ${res.status}`);
          if (attempt < 2) await sleep(120 * Math.pow(2, attempt + 1));
          continue;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: any = await res.json();
        if (data?.error) {
          throw new Error(`RPC error: ${String(data.error?.message || "unknown error")}`);
        }
        if (!("result" in data)) throw new Error("malformed RPC response");
        return data.result;
      } catch (err) {
        lastErr = err;
        const msg = String((err as any)?.message || err).toLowerCase();
        const retryable =
          msg.includes("timeout") || msg.includes("rate limit") ||
          msg.includes("too many requests") || msg.includes("econnreset") ||
          msg.includes("etimedout") || msg.includes("fetch failed");
        if (!retryable || attempt === 2) throw err;
        await sleep(120 * Math.pow(2, attempt + 1));
      }
    }
    throw lastErr;
  }

  function wrap<T>(label: string, fn: () => Promise<T>): Promise<T> {
    return fn().catch((err) => {
      const msg = String((err as any)?.message || err);
      if (msg.startsWith("RPC_ERROR:")) throw err;
      throw new Error(`RPC_ERROR: failed to fetch ${label}: ${msg}`);
    });
  }

  function tokenScanStart(): number {
    const raw = options.tokenScanFromBlock ?? process.env.INFURA_TOKEN_SCAN_FROM_BLOCK;
    if (raw === undefined || raw === "") return 0;
    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isInteger(n) || n < 0) {
      throw new Error(`Invalid token scan start block: ${String(raw)}`);
    }
    return n;
  }

  async function currentBlock(chainId: number): Promise<number> {
    return parseInt(await rpc(chainId, "eth_blockNumber", []), 16);
  }

  async function nonceAt(
    address: string,
    chainId: number,
    block: number | "latest"
  ): Promise<number> {
    const tag = block === "latest" ? "latest" : "0x" + block.toString(16);
    try {
      return parseInt(await rpc(chainId, "eth_getTransactionCount", [address, tag]), 16);
    } catch (err) {
      if (block !== "latest" && isArchiveStateError(err)) {
        throw archiveStateError("historical account nonce", err);
      }
      throw err;
    }
  }

  // Smallest block B in [0, latest] with nonceAt(B) >= target.
  // Historical nonce queries need archive state access.
  async function firstBlockWithNonce(
    address: string,
    chainId: number,
    target: number,
    latest: number
  ): Promise<number> {
    let lo = 0;
    let hi = latest;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((await nonceAt(address, chainId, mid)) >= target) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  return {
    async getCurrentBlock(chainId: number = 1): Promise<number> {
      return wrap("current block", () => currentBlock(chainId));
    },

    async getTotalOutboundTxCount(
      address: string,
      chainId: number = 1
    ): Promise<number | null> {
      if (!isValidAddress(address)) return null;
      return wrap("outbound tx count", () => nonceAt(address, chainId, "latest"));
    },

    async getFirstOutboundTxBlock(
      address: string,
      chainId: number = 1
    ): Promise<number | null> {
      if (!isValidAddress(address)) return null;
      return wrap("first outbound tx block", async () => {
        if ((await nonceAt(address, chainId, "latest")) === 0) return null;
        return firstBlockWithNonce(address, chainId, 1, await currentBlock(chainId));
      });
    },

    async getLastOutboundTxBlock(
      address: string,
      chainId: number = 1
    ): Promise<number | null> {
      if (!isValidAddress(address)) return null;
      return wrap("last outbound tx block", async () => {
        const total = await nonceAt(address, chainId, "latest");
        if (total === 0) return null;
        return firstBlockWithNonce(address, chainId, total, await currentBlock(chainId));
      });
    },

    async getFirstTokenTransferInBlock(
      walletAddress: string,
      tokenAddress: string,
      chainId: number = 1
    ): Promise<number | null> {
      if (!isValidAddress(walletAddress) || !isValidAddress(tokenAddress)) return null;
      return wrap("first token transfer block", async () => {
        const latest = await currentBlock(chainId);
        const padded = ethers.zeroPadValue(walletAddress, 32);
        // ERC-20/721 Transfer(from,to,...): recipient is topic 2.
        // ERC-1155 TransferSingle/Batch(operator,from,to,...): topic 3.
        const filters = [
          { topics: [[TRANSFER_TOPIC], null, padded] },
          { topics: [[TRANSFER_SINGLE_TOPIC, TRANSFER_BATCH_TOPIC], null, null, padded] },
        ];
        let best: number | null = null;
        for (const { topics } of filters) {
          let from = tokenScanStart();
          let chunk = 500_000;
          while (from <= latest) {
            const to = Math.min(from + chunk - 1, latest);
            let logs: any;
            try {
              logs = await rpc(chainId, "eth_getLogs", [
                {
                  address: tokenAddress,
                  topics,
                  fromBlock: "0x" + from.toString(16),
                  toBlock: "0x" + to.toString(16),
                },
              ]);
            } catch (err) {
              const msg = String((err as any)?.message || err).toLowerCase();
              if (
                chunk > 1 &&
                (msg.includes("limit") || msg.includes("range") ||
                  msg.includes("too many") || msg.includes("exceed"))
              ) {
                chunk = Math.max(1, Math.floor(chunk / 2));
                continue;
              }
              throw err;
            }
            if (!Array.isArray(logs)) throw new Error("malformed eth_getLogs response");
            if (logs.length > 0) {
              const block = parseInt(logs[0].blockNumber, 16);
              if (best === null || block < best) best = block;
              break;
            }
            from = to + 1;
          }
        }
        return best;
      });
    },
  };
}
