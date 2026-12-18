import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { ethers } from "ethers";

import { proveTokenHold } from "../src/rules/tokenHold/tokenHold";
import { ErrorCode } from "../src/types/ErrorCode";
import { submitCommand } from "../src/cli/commands/submit";
import { publicSignalsAssertEligibility, verifyProof } from "../src/sdk/verifyProof";
import { toSolidityProof } from "../src/sdk/eth";
import { executeRule } from "../src/sdk/executeRule";
import { generateZKProof } from "../src/zk/generateProof";
import { verifyCommand } from "../src/cli/commands/verify";
import { ZKEligibilitySDK } from "../src/sdk/ZKEligibilitySDK";
import { createInfuraProvider } from "../src/providers/infura";

async function testInvalidTokenAddressRejected(): Promise<void> {
  const res = await proveTokenHold("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", {
    tokenAddress: "not-an-address",
    minHoldBlocks: 100,
  });
  assert.equal(res.isValid, false);
  if (!res.isValid) {
    assert.equal(res.reason, ErrorCode.INVALID_PARAMS);
  }
}

async function testSubmitCommandRejectsInvalidNonceAndExpiry(): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zk-sdk-test-"));
  const proofPath = path.join(tmp, "proof.json");
  const publicPath = path.join(tmp, "public.json");
  fs.writeFileSync(proofPath, JSON.stringify({ a: ["0", "0"], b: [["0", "0"], ["0", "0"]], c: ["0", "0"] }));
  fs.writeFileSync(publicPath, JSON.stringify(["1"]));

  process.env.PROVIDER_URL = "https://example.invalid";
  process.env.PRIVATE_KEY = "0x" + "11".repeat(32);

  // Invalid nonce should fail before any RPC call.
  await assert.rejects(
    () => submitCommand(["WALLET_AGE", proofPath, publicPath, "0x000000000000000000000000000000000000dEaD", "NaN"]),
    /Invalid nonce/
  );

  // Mock getBlockNumber to avoid network for expiry validation path.
  const originalGetBlockNumber = (ethers.JsonRpcProvider as any).prototype.getBlockNumber;
  (ethers.JsonRpcProvider as any).prototype.getBlockNumber = async function () {
    return 1000;
  };

  try {
    await assert.rejects(
      () => submitCommand(["WALLET_AGE", proofPath, publicPath, "0x000000000000000000000000000000000000dEaD", "1", "999"]),
      /Invalid expiryBlock/
    );
  } finally {
    (ethers.JsonRpcProvider as any).prototype.getBlockNumber = originalGetBlockNumber;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function testEligibilityGateReplayGuardsPresent(): void {
  const gatePath = path.resolve("contracts", "gate", "EligibilityGate.sol");
  const source = fs.readFileSync(gatePath, "utf-8");

  assert.match(source, /mapping\(bytes32 => bool\) public usedProofDigests;/);
  assert.match(source, /if \(usedProofDigests\[digest\]\) revert ProofAlreadyUsed\(\);/);
  assert.match(source, /if \(usedNonces\[ruleId\]\[msg\.sender\] >= nonce\) revert NonceAlreadyUsed\(\);/);
  assert.match(source, /if \(block\.number > expiryBlock\) revert ProofExpired\(\);/);
  assert.match(source, /if \(expiryBlock > block\.number \+ MAX_PROOF_LIFETIME\) revert ExpiryTooFar\(\);/);
}

function testPublicSignalsEligibility(): void {
  // A proof of a FALSE statement verifies cryptographically with
  // signals ["0"]; it must never count as eligibility.
  assert.equal(publicSignalsAssertEligibility(["1"]), true);
  assert.equal(publicSignalsAssertEligibility(["0"]), false);
  assert.equal(publicSignalsAssertEligibility([]), false);
  assert.equal(publicSignalsAssertEligibility(["0", "1", "0", "0"]), true);
  assert.equal(publicSignalsAssertEligibility(["1", "1", "0", "0"]), false);
  assert.equal(publicSignalsAssertEligibility(["2"]), false);
  assert.equal(publicSignalsAssertEligibility("1"), false);
}

async function testVerifyProofRejectsFalseStatementSignals(): Promise<void> {
  // Every boolean rule emits one public signal; ACTIVITY_CLASS emits 4.
  for (const rule of ["WALLET_AGE", "MIN_ACTIVITY", "COOLDOWN", "TOKEN_HOLD"]) {
    const res = await verifyProof(rule, {}, ["0"]);
    assert.equal(res.isValid, false, rule);
    if (!res.isValid) assert.equal(res.reason, ErrorCode.PROOF_OUTPUT_FALSE, rule);
  }
  for (const signals of [["0", "0", "0", "0"], ["1", "1", "0", "0"], ["2", "0", "0", "0"]]) {
    const res = await verifyProof("ACTIVITY_CLASS", {}, signals);
    assert.equal(res.isValid, false, signals.join(","));
    if (!res.isValid) assert.equal(res.reason, ErrorCode.PROOF_OUTPUT_FALSE);
  }
}

function testToSolidityProofConversion(): void {
  const snark = { pi_a: ["1", "2", "1"], pi_b: [["3", "4"], ["5", "6"], ["1", "0"]], pi_c: ["7", "8", "1"] };
  const sol = toSolidityProof(snark);
  assert.deepEqual(sol.a, ["1", "2"]);
  assert.deepEqual(sol.b, [["4", "3"], ["6", "5"]]); // pi_b swap
  assert.deepEqual(sol.c, ["7", "8"]);
  assert.throws(() => toSolidityProof({ nope: true }), /Invalid proof/);
  assert.throws(() => toSolidityProof({ pi_a: ["1"], pi_b: [["3"]], pi_c: [] }), /Invalid proof/);
  assert.throws(
    () => toSolidityProof({ a: ["x", "2"], b: [["3", "4"], ["5", "6"]], c: ["7", "8"] }),
    /Invalid proof/
  );
}

async function testUnknownRuleReturnsInvalidParams(): Promise<void> {
  const res = await executeRule("UNKNOWN" as any, "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", {});
  assert.equal(res.isValid, false);
  if (!res.isValid) assert.equal(res.reason, ErrorCode.INVALID_PARAMS);
}

function testGateChecksEligibleSignals(): void {
  const source = fs.readFileSync(path.resolve("contracts", "gate", "EligibilityGate.sol"), "utf-8");
  assert.match(source, /_signalsAssertEligibility\(publicSignals\)/);
  assert.match(source, /revert InvalidPublicSignals\(\);/);
}

function testGateMatchesVerifierAbi(): void {
  // Generated verifiers take fixed-size signal arrays; a dynamic
  // uint256[] interface has a different selector and cannot call them.
  const gate = fs.readFileSync(path.resolve("contracts", "gate", "EligibilityGate.sol"), "utf-8");
  assert.match(gate, /uint256\[1\] calldata publicSignals/);
  assert.match(gate, /uint256\[4\] calldata publicSignals/);
  assert.doesNotMatch(gate, /uint256\[\] calldata publicSignals\) external view/);
  for (const name of ["WalletAge", "MinActivity", "CoolDown", "TokenHold"]) {
    const verifier = fs.readFileSync(
      path.resolve("contracts", "verifiers", `${name}verifier.sol`), "utf-8");
    assert.match(verifier, /uint\[1\] calldata _pubSignals/, name);
  }
  const activity = fs.readFileSync(
    path.resolve("contracts", "verifiers", "ActivityClassverifier.sol"), "utf-8");
  assert.match(activity, /uint\[4\] calldata _pubSignals/);
}

async function testProveAndVerifyAllRulesOffline(): Promise<void> {
  const cases: Array<[string, Record<string, number>, string[]]> = [
    ["WALLET_AGE", { first_tx_block: 100, threshold_block: 200 }, ["1"]],
    ["MIN_ACTIVITY", { tx_count: 50, min_tx: 10 }, ["1"]],
    ["COOLDOWN", { current_block: 1000, last_tx_block: 100, cooldown_blocks: 500 }, ["1"]],
    ["TOKEN_HOLD", { first_token_tx_block: 100, current_block: 1000, min_hold_blocks: 500 }, ["1"]],
    ["ACTIVITY_CLASS", { tx_count: 65_535 }, ["0", "0", "0", "1"]],
  ];
  for (const [ruleId, input, expected] of cases) {
    const { proof, publicSignals } = await generateZKProof({ ruleId, input });
    assert.deepEqual(publicSignals, expected, ruleId);
    const verified = await verifyProof(ruleId, proof, publicSignals);
    assert.equal(verified.isValid, true, ruleId);
  }
}

async function testCliVerifyRejectsFalseStatementProof(): Promise<void> {
  const { proof, publicSignals } = await generateZKProof({
    ruleId: "MIN_ACTIVITY",
    input: { tx_count: 0, min_tx: 10 },
  });
  assert.deepEqual(publicSignals, ["0"]);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zk-sdk-test-"));
  try {
    const proofPath = path.join(tmp, "proof.json");
    const publicPath = path.join(tmp, "public.json");
    fs.writeFileSync(proofPath, JSON.stringify(proof));
    fs.writeFileSync(publicPath, JSON.stringify(publicSignals));
    process.exitCode = undefined;
    await verifyCommand(["MIN_ACTIVITY", proofPath, publicPath]);
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = undefined;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function testOnboardMissingParamsDoesNotThrow(): Promise<void> {
  const result = await ZKEligibilitySDK.onboard("not-a-wallet", undefined as any);
  assert.equal(result.canOnboard, false);
  assert.equal(result.failedRules.length, 5);
}


async function testInfuraProviderOffline(): Promise<void> {
  // Wallet sent txs in blocks 100, 250, 900; latest block 1000.
  const txBlocks = [100, 250, 900];
  const fetchFn = (async (_url: string, init: any) => {
    const { method, params } = JSON.parse(init.body);
    let result: any;
    if (method === "eth_blockNumber") result = "0x3e8";
    else if (method === "eth_getTransactionCount") {
      const tag = params[1];
      const block = tag === "latest" ? 1000 : parseInt(tag, 16);
      result = "0x" + txBlocks.filter((b) => b <= block).length.toString(16);
    } else if (method === "eth_getLogs") {
      const from = parseInt(params[0].fromBlock, 16);
      const to = parseInt(params[0].toBlock, 16);
      result = from <= 42 && 42 <= to && params[0].topics.length === 3
        ? [{ blockNumber: "0x2a" }] : [];
    } else throw new Error("unexpected method " + method);
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
  }) as any;
  const provider = createInfuraProvider({ apiKey: "test-key-123", fetchFn });
  const wallet = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
  assert.equal(await provider.getCurrentBlock(1), 1000);
  assert.equal(await provider.getTotalOutboundTxCount(wallet, 1), 3);
  assert.equal(await provider.getFirstOutboundTxBlock(wallet, 1), 100);
  assert.equal(await provider.getLastOutboundTxBlock(wallet, 1), 900);
  assert.equal(
    await provider.getFirstTokenTransferInBlock(wallet, "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 1),
    42
  );
  assert.equal(await provider.getTotalOutboundTxCount("not-an-address", 1), null);
  await assert.rejects(() => provider.getCurrentBlock(999), /RPC_ERROR/);

  const failing = createInfuraProvider({
    apiKey: "test-key-123",
    fetchFn: (async () => ({
      ok: true, status: 200,
      json: async () => ({ jsonrpc: "2.0", id: 1, error: { message: "missing trie node" } }),
    })) as any,
  });
  await assert.rejects(() => failing.getCurrentBlock(1), /RPC_ERROR.*missing trie node/);

  // Historical nonce without archive state: clear archive error.
  const noArchive = createInfuraProvider({
    apiKey: "test-key-123",
    fetchFn: (async (_url: string, init: any) => {
      const { method, params } = JSON.parse(init.body);
      if (method === "eth_blockNumber") {
        return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x3e8" }) };
      }
      if (method === "eth_getTransactionCount" && params[1] === "latest") {
        return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x3" }) };
      }
      return {
        ok: true, status: 200,
        json: async () => ({ jsonrpc: "2.0", id: 1, error: { message: "missing trie node" } }),
      };
    }) as any,
  });
  await assert.rejects(
    () => noArchive.getFirstOutboundTxBlock(wallet, 1),
    /RPC_ERROR.*archive state access/
  );

  // Token scan start block bounds the log scan.
  const seenFrom: number[] = [];
  const bounded = createInfuraProvider({
    apiKey: "test-key-123",
    tokenScanFromBlock: 500,
    fetchFn: (async (_url: string, init: any) => {
      const { method, params } = JSON.parse(init.body);
      let result: any;
      if (method === "eth_blockNumber") result = "0x3e8";
      else if (method === "eth_getLogs") {
        seenFrom.push(parseInt(params[0].fromBlock, 16));
        result = params[0].topics.length === 3 ? [{ blockNumber: "0x258" }] : [];
      } else throw new Error("unexpected method " + method);
      return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
    }) as any,
  });
  assert.equal(
    await bounded.getFirstTokenTransferInBlock(wallet, "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 1),
    600
  );
  assert.ok(seenFrom.length > 0 && seenFrom.every((f) => f >= 500));
}

async function main(): Promise<void> {
  await testInvalidTokenAddressRejected();
  await testSubmitCommandRejectsInvalidNonceAndExpiry();
  testEligibilityGateReplayGuardsPresent();
  testPublicSignalsEligibility();
  await testVerifyProofRejectsFalseStatementSignals();
  testToSolidityProofConversion();
  await testUnknownRuleReturnsInvalidParams();
  testGateChecksEligibleSignals();
  testGateMatchesVerifierAbi();
  await testProveAndVerifyAllRulesOffline();
  await testCliVerifyRejectsFalseStatementProof();
  await testOnboardMissingParamsDoesNotThrow();
  await testInfuraProviderOffline();
  console.log("security-regression: all checks passed");
  process.exit(0);
}

main().catch((err) => {
  console.error("security-regression failed:", err);
  process.exit(1);
});
