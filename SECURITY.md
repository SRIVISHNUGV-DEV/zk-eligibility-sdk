# Security Model and Threat Model

** This SDK intentionally does not attempt to solve identity,
sybil resistance alone, or social trust.
It proves on-chain facts only **

---

## Status: beta, unaudited — read this first

This SDK is `1.0.0-beta.9`. It has **not** had a third-party audit.
The provenance of the Groth16 trusted setup behind the shipped
`.zkey` files is **not documented** in this repository; do not assume a
multi-party ceremony took place.

### Known limitation: proofs are not bound to a wallet or threshold

Every circuit input (wallet facts *and* thresholds such as `min_tx`)
is a **private** signal; the only public signal is the boolean output
(or one-hot class). Consequences:

- Anyone can generate a valid proof from invented inputs
  (e.g. `tx_count = 999999, min_tx = 10`) without owning any wallet.
  This was reproduced locally against the shipped artifacts.
- A verifying proof therefore proves only: "the prover knew private
  inputs satisfying the circuit." It does **not** prove those inputs
  came from the claimed wallet, chain, or threshold.
- The SDK's own flow fetches facts from an RPC provider before proving,
  so proofs produced *by this SDK, unmodified, on a trusted machine*
  reflect provider data. A verifier who accepts proofs from untrusted
  provers gets no such guarantee.

Fixing this properly requires making thresholds (and a wallet binding /
nullifier) public inputs and recompiling circuits, keys, and verifiers
— a breaking change planned before any 1.0. Until then, treat proofs
as an attestation format for a trusted prover, not as trustless
eligibility. Do not gate value-bearing decisions on them alone.

---

## What verification establishes

If a proof verifies, then under the Groth16 assumptions and a sound
trusted setup, the prover knew private inputs satisfying the circuit.
That is the full statement. In particular, verification does not
establish that the inputs came from a particular wallet, chain, or
threshold (see the binding limitation above).

The proof system is Groth16 on BN128. Verification keys are published
in this repository and circuit artifact hashes are pinned in
`src/circuits/manifest.json`.

---

## What We Assume (Explicitly)

No ZK system is assumption-free. Ours are:

### 1. Correct Blockchain Data
**Assumption:** Your RPC provider (Alchemy, Infura, etc.) returns truthful, canonical chain data.

**Why it matters:** All eligibility statements depend on on-chain facts.

**Mitigation:**
- Use reputable, audited providers (Alchemy, Infura, QuickNode)
- Run your own node for maximum trust
- Verify consistency across multiple providers

**If violated:** Proofs reflect incorrect facts. Not the SDK's fault—provider's.

---

### 2. Trusted Setup Integrity
**Assumption:** The Groth16 trusted setup was performed correctly by trusted parties.

**Why it matters:** Groth16 requires a one-time setup. If compromised, soundness breaks.

**Mitigation:**
- Verification keys are public and auditable
- Artifact hashes are pinned in `src/circuits/manifest.json` and
  checked at runtime

**Status:** ⚠️ Setup provenance undocumented in this repo. Assume the
setup could be compromised until a documented ceremony replaces it.

---

### 3. Honest prover
**Assumption:** The SDK generates witness data internally; users cannot inject arbitrary values.

**Why it matters:** Proofs are only sound if inputs are correct.

**Reality:**
- The SDK fetches blockchain data directly, but nothing forces a
  prover to use this SDK. Inputs are private, so invented inputs that
  satisfy the circuit produce valid proofs (see limitation above).

**Status:** ❌ Not enforced against untrusted provers. This is the
SDK's main known limitation.

---

### 4. Cryptographic Hardness
**Assumption:** Discrete logarithm problem is hard on BN128. Elliptic curve crypto is secure.

**Why it matters:** These are foundational to all ZK proofs.

**Mitigation:** These are the same assumptions used by Bitcoin, Ethereum, and all major ZK projects.

**Status:** ✅ Well-established, standard

---

## Threat Model

### Adversaries We Consider

👤 **Users attempting to fake eligibility**
- Trying to generate a proof for a false circuit statement
- **Result:** Not possible under the Groth16 assumptions. But because
  inputs are private, a proof from invented inputs that satisfy the
  circuit verifies — see the binding limitation above.

👤 **Users trying to overflow circuits**
- Submitting `minTx = 2^256`
- **Result:** Caught at SDK level, rejected before ZK

👤 **Developers misusing the SDK**
- Using invalid parameters or wrong circuits
- **Result:** Clear error messages, safe defaults, documentation

---

### Adversaries We Do NOT Consider

❌ **Fully malicious RPC provider**
- If Alchemy is hacked, we cannot prove historical facts
- **Mitigation:** Use trusted providers or your own node

❌ **Consensus-breaking blockchain attack**
- 51% attack, finality violation, etc.
- **Mitigation:** This is blockchain's problem, not ours

❌ **Cryptographic breaks**
- If SHA-256 or elliptic curves break
- **Mitigation:** Same assumption as all of Web3

---

## What This SDK Does NOT Prove

### These Are Out of Scope

❌ **Wallet ownership** (no signature verification)  
❌ **Identity or humanity**  
❌ **Intent or motivation**  
❌ **That wallet is not a contract**  
❌ **That RPC provider is not adversarial**  
❌ **Real-time guarantees under chain reorgs**  
❌ **Off-chain business logic correctness**  

**This is intentional.** These are your application's responsibility , we explicitly state that checking these lie within your responsibility and not ours 

---

## Parameter Validation & Overflow Safety

### Design Principle

> **All insane inputs are caught before any ZK computation.**

### What We Validate

✅ **Range checks**
- `minTx` cannot exceed chain's total transactions
- `cooldownBlocks` cannot exceed chain age
- Block numbers fit in 64 bits

✅ **Sanity checks**
- Negative values rejected
- Absurd values rejected
- Non-integer values rejected

✅ **Early failure**
- TypeScript validation runs first
- No cryptographic operations on bad data
- Deterministic error messages

### Example
```typescript
// This is caught BEFORE ZK execution:
const proof = await SDK.prove("MIN_ACTIVITY", wallet, {
  minTx: -100  // ❌ Rejected
});
// Error: INVALID_MIN_TX
// Result: Safe, no proof generated
```

---

## ZK Circuit Safety

### All Circuits

✅ Use explicit bit-widths (64-bit primary, 32-bit comparisons)  
✅ Contain no unconstrained signals  
✅ Enforce boolean outputs (0 or 1 only)  
✅ Fail cryptographically if constraints violated  

### No Circuit

❌ Defaults to true  
❌ Silently overflows  
❌ Auto-corrects invalid values  

**If a constraint fails, the proof fails. Period.**

---

## Failure Modes

The SDK fails in exactly three explicit ways:

### Type 1: Input Validation Failure (Fastest)
```
Invalid parameters → TypeScript error
No ZK computation
Deterministic failure message
Example: minTx > chain height
```

### Type 2: Cryptographic Failure
```
Constraint violation → Proof generation fails
Witness generation error
Deterministic failure
Example: first_tx > current_block
```

### Type 3: External Failure
```
RPC provider down → Network error
No proof generated
Clear error code
```

**All failures are:**
- ✅ Deterministic (same input = same failure)
- ✅ Explicit (clear error messages)
- ✅ Safe (no silent partial success)
- ✅ Non-ambiguous

---

## Side-Channel Considerations

### What We Do NOT Protect

⚠️ **Timing side-channels**
- Proof generation time varies by circuit complexity
- No effort made to hide timing

⚠️ **Memory access patterns**
- Standard implementation (not constant-time)

### Why This Is Okay

For most Web3 use cases (eligibility proving, airdrop gates), timing attacks are impractical:
- Users run SDK on their own machine
- No observable timing from untrusted observer
- Adversary cannot measure precise timing

### For High-Adversarial Environments

If you need side-channel resistance:
- Run proof generation on isolated hardware
- Or implement custom constant-time variants
- Not in scope for v1.0

---

## On-Chain Verification

### Proofs Are Fully Verifiable On-Chain

✅ Standard Groth16 format  
✅ No private data required  
✅ Can be verified by any Solidity smart contract  
✅ ~280k gas per verification (typical)  

### Example Solidity Verifier
```solidity
function verifyEligibility(
  uint256[2] calldata pi_a,
  uint256[2][2] calldata pi_b,
  uint256[2] calldata pi_c,
  uint256[4] calldata publicSignals
) external view returns (bool) {
  return verifier.verifyProof(pi_a, pi_b, pi_c, publicSignals);
}
```

---

## Versioning

This is a pre-1.0 beta. Circuit definitions, constraint systems,
verification keys, and rule semantics may change between beta releases;
the wallet/threshold binding fix described above requires exactly such
a change. Breaking changes are called out in
[CHANGELOG.md](./CHANGELOG.md). Pin an exact version if you integrate.

---

## Responsible Disclosure

### If You Find a Vulnerability

🚨 **DO NOT:**
- Open a public GitHub issue
- Discuss in Discord/forums
- Create a PR

✅ **DO:**
1. Use GitHub private vulnerability reporting on this repository
   (Security tab → Report a vulnerability), or email the maintainer
   via the address on their GitHub profile
2. Include reproduction steps
3. Specify affected rule(s)
4. Describe expected vs actual behavior

### Response Time
Best-effort; this is a small open-source project with no SLA.
Acknowledgement target: 7 days.

---

## Audit Status

| Aspect | Status | Notes |
|--------|--------|-------|
| **Circuit Logic** | ⚠️ Self-reviewed | No formal verification |
| **TypeScript SDK** | 🧪 Beta | Offline security regression tests |
| **Trusted Setup** | ⚠️ Undocumented | Provenance not recorded in repo |
| **Third-party Audit** | ❌ None | Not audited |

---

## Final Security Statement

**If a proof verifies, the prover knew private inputs satisfying the
circuit. Binding those inputs to a wallet and threshold is the
integrator's trust problem today (see the limitation above).**

---

**For detailed rule semantics, see [RULES.md](./RULES.md).**

---

## Nonce Issuance & Proof Replay Protection (Operational Guidance)

The on-chain gate requires `nonce` + `expiryBlock` when submitting proofs. This prevents indefinite replay of valid proofs.

Operational recommendations:
- Issue nonces from a trusted backend service that authenticates requests (e.g., API key, user session, signed challenge).
- Nonces should be monotonic per `(ruleId, requester)` and persisted in your backend.
- `expiryBlock` should be short (recommended <= 100 blocks) to limit replay window.
- Record and monitor issued nonces and proof submissions; alert on repeated failures.

Implementation notes:
- The SDK provides `src/sdk/eth.ts::submitProofOnChain` to submit proofs. The SDK does not manage nonce issuance — this is application-specific.

Additionally the SDK exposes a helper to compute canonical rule identifiers used on-chain: `src/sdk/eth.ts::makeRuleId(name)` which returns `keccak256(toUtf8Bytes(name))`. Use `makeRuleId("WALLET_AGE")` to generate the same bytes32 `ruleId` the contracts expect.

---

## Distributed Rate Limiting

Local in-process limiters help during development, but production must use a centralized limiter (API gateway or Redis-backed token bucket) to protect RPC providers and proof-generation resources across instances.

Suggested minimal setup:
- API Gateway (Cloud provider) with per-IP and per-API-key limits.
- Redis-backed token bucket for shared quotas across pods (e.g., `rate-limiter-flexible`).
- Separate quotas for lightweight RPC queries and heavy proof-generation tasks.

---

## Circuit Artifact Integrity

Action items before production:
- Keep `src/circuits/manifest.json` checksums updated whenever circuit artifacts change (`.wasm`, `.zkey`, `verification_key.json`).
- Sign and publish the manifest with release artifacts. The SDK verifies checksums at runtime via `src/zk/cache.ts`.

