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

async function main(): Promise<void> {
  await testInvalidTokenAddressRejected();
  await testSubmitCommandRejectsInvalidNonceAndExpiry();
  testEligibilityGateReplayGuardsPresent();
  testPublicSignalsEligibility();
  await testVerifyProofRejectsFalseStatementSignals();
  testToSolidityProofConversion();
  await testUnknownRuleReturnsInvalidParams();
  testGateChecksEligibleSignals();
  console.log("security-regression: all checks passed");
}

main().catch((err) => {
  console.error("security-regression failed:", err);
  process.exit(1);
});
