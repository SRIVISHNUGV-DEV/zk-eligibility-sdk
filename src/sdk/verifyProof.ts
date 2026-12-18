import { verifyZKProof } from "../zk/verifyProof";
import { ErrorCode } from "../types/ErrorCode";

export type VerifyProofResult =
  | { isValid: true }
  | { isValid: false; reason: ErrorCode };

/**
 * A Groth16 proof can verify for a FALSE statement: the circuit output
 * (isValid=0) is itself a public signal. Verification must therefore
 * check both proof validity AND that the public signals assert
 * eligibility. Boolean rules emit [1]; ACTIVITY_CLASS emits a one-hot
 * vector of length 4.
 */
export function publicSignalsAssertEligibility(publicSignals: unknown): boolean {
  if (!Array.isArray(publicSignals)) return false;
  const signals = publicSignals.map((v) => String(v));
  if (signals.length === 1) return signals[0] === "1";
  if (signals.length === 4) {
    return signals.every((v) => v === "0" || v === "1") &&
      signals.filter((v) => v === "1").length === 1;
  }
  return false;
}

export async function verifyProof(
  ruleId: string,
  proof: any,
  publicSignals: any
): Promise<VerifyProofResult> {
  try {
    if (!publicSignalsAssertEligibility(publicSignals)) {
      return { isValid: false, reason: ErrorCode.PROOF_OUTPUT_FALSE };
    }
    const isValid = await verifyZKProof(ruleId, proof, publicSignals);
    if (isValid) {
      return { isValid: true };
    } else {
      return { isValid: false, reason: ErrorCode.PROOF_VERIFICATION_FAILED };
    }
  } catch (err: any) {
    console.error("Proof verification error:", err);
    return { isValid: false, reason: ErrorCode.PROOF_VERIFICATION_FAILED };
  }
}
