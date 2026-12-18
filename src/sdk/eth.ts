import { ethers } from "ethers";

const ELIGIBILITY_GATE_ABI = [
  "function verifyEligibility(bytes32 ruleId, tuple(uint256[2] a, uint256[2][2] b, uint256[2] c) proof, uint256[] publicSignals, uint256 nonce, uint256 expiryBlock) returns (bool)",
  "event ProofVerified(bytes32 indexed ruleId, address indexed verifier, address indexed sender, uint256 nonce, bool isValid, uint256 blockNumber)",
];

export interface EthSubmitResult {
  txHash: string;
  wait: () => Promise<ethers.TransactionReceipt>;
}

export interface SolidityProof {
  a: [string, string];
  b: [[string, string], [string, string]];
  c: [string, string];
}

/**
 * Convert a snarkjs Groth16 proof ({ pi_a, pi_b, pi_c }) to the
 * Solidity verifier tuple. Note the pi_b coordinate swap required by
 * the EVM pairing precompile ordering. Already-converted proofs pass
 * through after shape validation.
 */
export function toSolidityProof(proof: any): SolidityProof {
  if (proof && Array.isArray(proof.pi_a) && Array.isArray(proof.pi_b) && Array.isArray(proof.pi_c)) {
    return {
      a: [String(proof.pi_a[0]), String(proof.pi_a[1])],
      b: [
        [String(proof.pi_b[0][1]), String(proof.pi_b[0][0])],
        [String(proof.pi_b[1][1]), String(proof.pi_b[1][0])],
      ],
      c: [String(proof.pi_c[0]), String(proof.pi_c[1])],
    };
  }
  if (proof && Array.isArray(proof.a) && Array.isArray(proof.b) && Array.isArray(proof.c)) {
    return proof as SolidityProof;
  }
  throw new Error("Invalid proof: expected snarkjs { pi_a, pi_b, pi_c } or Solidity { a, b, c } shape");
}

export async function submitProofOnChain(
  providerOrSigner: ethers.ContractRunner,
  gateAddress: string,
  ruleId: string,
  proof: SolidityProof | { pi_a: any; pi_b: any; pi_c: any },
  publicSignals: Array<string | number>,
  nonce: number,
  expiryBlock: number,
  overrides?: ethers.Overrides
): Promise<EthSubmitResult> {
  if (!ethers.isAddress(gateAddress)) {
    throw new Error("Invalid gate address");
  }
  if (!ruleId || typeof ruleId !== "string") {
    throw new Error("Invalid ruleId");
  }

  if (!Array.isArray(publicSignals) || publicSignals.length === 0) {
    throw new Error("Invalid publicSignals: expected a non-empty array");
  }
  if (!Number.isSafeInteger(nonce) || nonce <= 0) {
    throw new Error("Invalid nonce: expected a positive integer");
  }
  if (!Number.isSafeInteger(expiryBlock) || expiryBlock <= 0) {
    throw new Error("Invalid expiryBlock: expected a positive integer");
  }

  const contract = new ethers.Contract(gateAddress, ELIGIBILITY_GATE_ABI, providerOrSigner);
  const tx = await contract.verifyEligibility(ruleId, toSolidityProof(proof), publicSignals, nonce, expiryBlock, overrides ?? {});

  return {
    txHash: tx.hash as string,
    wait: async () => tx.wait(),
  };
}

export function makeRuleId(name: string): string {
  return ethers.keccak256(ethers.toUtf8Bytes(name));
}
