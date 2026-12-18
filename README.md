# ZK Eligibility SDK

[![CI](https://github.com/SRIVISHNUGV-DEV/zk-eligibility-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/SRIVISHNUGV-DEV/zk-eligibility-sdk/actions/workflows/ci.yml)

[![npm](https://img.shields.io/npm/v/zk-eligibility-sdk)](https://www.npmjs.com/package/zk-eligibility-sdk)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2F%20MIT-blue)](./LICENSE)

> **Status: beta (`1.0.0-beta.9`), unaudited.** Circuit inputs are private, so a proof alone does not bind to a specific wallet or threshold — read [SECURITY.md](./SECURITY.md) before integrating. Do not use as the sole gate for value-bearing decisions.

Groth16 eligibility proofs for wallet age, activity, holdings, and
cooldowns, with the trust assumptions stated up front.

The SDK fetches wallet facts from an RPC provider, evaluates a rule, and
produces a proof whose public signals contain only the rule result. The
proof does not contain the underlying metrics. It also does not, by
itself, bind those metrics to a wallet or threshold — see
[SECURITY.md](./SECURITY.md).

---

## Design

| Approach | Trade-off |
|----------|-----------|
| Public allowlist | Simple to verify; publishes the qualifying wallets. |
| Backend check | Flexible; the verifier trusts the backend's result. |
| This SDK | Portable Groth16 proof of a rule result; the verifier must still trust how the witness was produced (see SECURITY.md). |

---

## What it provides

- Five eligibility rules, a TypeScript SDK, the `zke` CLI, and an
  on-chain verifier contract.
- Groth16 proofs (BN128, via snarkjs) that can be checked off-chain or
  on-chain. A verifying proof shows the prover knew private inputs
  satisfying the circuit; it does not show where those inputs came from.
- Public signals limited to the rule result (a boolean, or a one-hot
  activity class). Wallet metrics are not included in the proof.
- Offline security regression tests (`npm run test:security`).

Current status is beta and unaudited, and the trusted-setup provenance
is undocumented. Read [SECURITY.md](./SECURITY.md) before integrating.

---

## 5 Eligibility Rules (Composable)

Rule statements below describe what the SDK evaluates when it builds a
witness from RPC data. A proof on its own establishes only that the
prover knew private inputs satisfying the circuit (see SECURITY.md).

### 1️⃣ Wallet Age
**Prove:** First transaction before block N  
**Use case:** Legacy-user access, loyalty tiers
**Privacy:** Exact age hidden, only proves eligibility  

### 2️⃣ Minimum Activity
**Prove:** At least N outbound transactions  
**Use case:** Active user filtering, engagement gates, bot detection  
**Privacy:** Exact count hidden, only proves threshold  

### 3️⃣ Cooldown Period
**Prove:** Inactive for N+ blocks  
**Use case:** Rate limiting, anti-spam, sequential access control  
**Privacy:** Last activity block hidden  

### 4️⃣ Token Hold Duration
**Prove:** Held token X for N+ blocks  
**Use case:** Holder privileges, loyalty programs, time-weighted access  
**Privacy:** Balances and transfer history hidden  

### 5️⃣ Activity Classification
**Prove:** Wallet falls into activity band (0–3)  
**Use case:** Fair distribution, tier-based rewards, heuristic filtering  
**Privacy:** Exact metrics hidden, only rough band revealed  

---

## Real-World Examples

**Airdrop Designer**
```
Requirement: "Only wallets active for 6+ months"
With ZK SDK: Users prove eligibility → receive airdrop
Result: The verifier checks a proof instead of the wallet's history.
Wallet binding and Sybil controls remain the application's job.
```

**DAO Treasury Manager**
```
Requirement: "Community governance token for users with 10+ tx"
With ZK SDK: Prove activity tier → vote with privacy
Result: Participation is gated on the proof result; membership and
wallet ownership are handled by the application.
```

**DeFi Protocol**
```
Requirement: "Risk-based access for established users"
With ZK SDK: Prove wallet age + activity → access premium features
Result: Access is gated on the proof result without publishing the
underlying activity metrics.
```

---

## Comparison

| Off-chain allowlist | This SDK |
|---------------------|----------|
| Publishes qualifying wallets | Publishes a proof and its result |
| Verifier trusts the list publisher | Verifier checks the proof, and trusts the prover's witness generation |
| Manual updates | Rule evaluation is automated |

---

## How It Works

```text
+------------------------------+
| User wallet address (public) |
+--------------+---------------+
               |
               v
+-------------------------------------------+     +------------------+
| Blockchain data fetch (RPC: Alchemy/etc.) |<----| RPC provider     |
+----------------------+--------------------+     +------------------+
                       |
                       v
+-------------------------------------------+
| SDK rule validation + witness preparation |
+----------------------+--------------------+
                       |
                       v
+-------------------------------------------+
| ZK circuit proving (Groth16 / snarkjs)    |
+----------------------+--------------------+
                       |
                       v
+-------------------------------------------+
| Proof + public signals                     |
| (verifiable off-chain or on-chain)         |
+-------------------------------------------+
```

The RPC provider sees the wallet address and the queries made for it.
The proof itself contains only the rule result; the fetched metrics stay
with whoever runs the SDK.

---

## Security model

- Invalid parameters are rejected in TypeScript before proving.
- Verification rejects proofs whose public signals assert a false
  statement; a false statement does not verify as eligible.
- The circuits are not audited and have not had formal verification.
- Proof generation is randomized, as Groth16 proving normally is; the
  public signals for a given witness are fixed.

**See [SECURITY.md](./SECURITY.md) for the threat model, assumptions,
and the known wallet/threshold binding limitation.**

---

## Quick Start

### Installation
```bash
npm install zk-eligibility-sdk@1.0.0-beta.9
```

### Basic Usage
```typescript
import "dotenv/config";
import { ZKEligibilitySDK } from "zk-eligibility-sdk";

// Prove wallet has at least 10 transactions
const proof = await ZKEligibilitySDK.prove(
  "MIN_ACTIVITY",
  "0xWalletAddress",
  { minTx: 10, chainId: 1 }
);

if (proof.isValid) {
  console.log("User is eligible ✅");
  // Grant access / send airdrop / etc
}
```

### SDK API Reference

The SDK exposes a small set of high-level helpers for common workflows. These are the primary programmatic entry points (TypeScript):

- `ZKEligibilitySDK.listRules()` : Returns an array of rule metadata (id, description, requiresParams, outputType).
- `ZKEligibilitySDK.getRule(ruleId)` : Returns the `RuleMeta` for a rule or throws if unknown.
- `ZKEligibilitySDK.prove(ruleId, walletAddress, params?)` : Runs witness generation + proof for a single rule and returns an `SDKResult` (either `{ isValid: true, proof, publicSignals }` or `{ isValid: false, reason }`).
- `ZKEligibilitySDK.onboard(walletAddress, params)` : Convenience helper that runs prove+verify for all rules and returns an `OnboardResult` with per-rule `prove`/`verify` status, `failedRules`, and any `proof`/`publicSignals` produced.

Lower-level utilities (advanced use):

- `generateProof({ ruleId, input })` : Direct wrapper over the internal ZK proof generator (returns `{ proof, publicSignals }`).
- `verifyProof(ruleId, proof, publicSignals)` : Verifies a proof against the verification key (returns `{ isValid: true }` or `{ isValid: false, reason }`).
- `executeRule(ruleId, wallet, params)` : Internal dispatcher used by the CLI and SDK; prefer using `ZKEligibilitySDK.prove` in application code.

If you're interacting with on-chain gates, the SDK provides Ethereum helpers in `src/sdk/eth.ts`:

- `submitProofOnChain(providerOrSigner, gateAddress, ruleId, proof, publicSignals, nonce, expiryBlock, overrides?)` : Submits a proof transaction to an `EligibilityGate` contract and returns `{ txHash, wait }`.
- `makeRuleId(name)` : Computes `keccak256` of the rule name (useful to build `bytes32` rule identifiers that match on-chain expectations).

Use these APIs when you need programmatic access beyond the CLI examples below.

### CLI
```bash
# List all rules
npx zke list-rules

# Generate a proof
npx zke prove MIN_ACTIVITY 0xWallet '{"minTx":10}'

# Run full onboarding flow (prove + verify across all rules)
npx zke onboard 0xWallet ./onboard-params.json

# Verify a proof
npx zke verify MIN_ACTIVITY proof.json public.json

# Submit proof on-chain (EligibilityGate)
npx zke submit WALLET_AGE proof.json public.json 0xGateAddress 1 20000000
```

### Supported Chains

Current supported `chainId` values:

- `1` : Ethereum Mainnet
- `137` : Polygon Mainnet
- `42161` : Arbitrum Mainnet

Pass `chainId` inside rule params:

```typescript
await ZKEligibilitySDK.prove("WALLET_AGE", wallet, {
  thresholdBlock: 20_000_000,
  chainId: 137
});
```

### On-Chain Verification
Proofs can be verified in a Solidity contract:
```solidity
groth16Verifier.verifyProof(
  proof.pi_a,
  proof.pi_b,
  proof.pi_c,
  publicSignals
);
 
```
We have also added a helper contract (EligibilityGate.sol) which will guarentee proper verification of calls based on the RuleId's 

RuleID's are the keccak256 hashes of the rule names and are enforced consistently across the SDK,CLI and on-chain contracts

1) keccak256(WALLET_AGE)
2) keccak256(COOLDOWN)
3) keccak256(MIN_ACTIVITY)
4) keccak256(TOKEN_HOLD)
5) keccak256(ACTIVITY_CLASS)

For Additional Information refer (contracts\README.md)
---

## Deployment Options

### Option 1: Off-Chain (Fastest)
- User generates proof locally
- SDK verifies proof
- Instant access/allowlisting
- **Best for:** Airdrops, quick distributions

### Option 2: On-Chain
- User generates proof
- Smart contract verifies proof
- Verification is public; witness generation is still trusted
- **Best for:** DAOs, protocols, public systems

### Option 3: Hybrid (Flexible)
- Backend verifies proof
- Backend gates access
- Combines backend policy with on-chain verification
- **Best for:** Enterprise integrations

---

## What This Does NOT Do

❌ Prove wallet ownership (no sig checks)  
❌ Bind a proof to a wallet/threshold (inputs are private — see SECURITY.md)  
❌ Prove identity or KYC status  
❌ Guarantee real-time state under reorgs  
❌ Prevent smart contract wallets  

These are outside the SDK's scope and remain the application's
responsibility.

---

## Specs

| Aspect | Spec |
|--------|------|
| **Proof System** | Groth16 (BN128 curve) |
| **Circuit Language** | Circom 2.0.0 |
| **Verification** | Off-chain + on-chain |
| **Supported Chains** | Ethereum, Polygon, Arbitrum |
| **Languages** | TypeScript/JavaScript |
| **Tests** | Offline security regression suite (`npm run test:security`) |
| **Status** | Beta (`1.0.0-beta.9`), unaudited |

---

## Governance & Support

**Versioning**
- Pre-1.0 beta: breaking changes may land in minor/beta releases and are noted in [CHANGELOG.md](./CHANGELOG.md)
- Circuit or key changes are always breaking

**Security Policy**
- Report vulnerabilities through GitHub private vulnerability reporting
- See [SECURITY.md](./SECURITY.md) for details

---

## Required: RPC Provider

This SDK does not ship with an RPC key. Two providers are supported
on Ethereum (1), Polygon (137), and Arbitrum One (42161):

**Alchemy (default)**

```bash
export ALCHEMY_API_KEY=<key>
```

**Infura**

```bash
export PROVIDER=infura
export INFURA_API_KEY=<key>
```

Outbound transaction facts use the same semantics on both providers:
the count is the account nonce (transactions sent by the wallet,
contract calls included, internal transfers excluded), and the
first/last outbound blocks are where that nonce first reached 1 and
its current value. First/last lookups query historical nonce state
and need archive state access on the provider plan; without it they
fail with an `RPC_ERROR` naming the archive requirement.

The Infura provider uses standard JSON-RPC only. Token-hold lookups
scan `Transfer` logs from genesis, which can be slow on busy tokens;
set `INFURA_TOKEN_SCAN_FROM_BLOCK` (for example to the token
deployment block) to bound the scan. Transfers before that block are
not seen, so set it no later than the wallet's first receipt.

## FAQ

**Q: Can I fake a proof?**
A: You cannot forge a Groth16 proof for a false circuit statement. But circuit inputs are private: anyone can generate a valid proof from invented inputs (e.g. `tx_count = 999999`). A proof therefore only means something when the verifier trusts how the witness was produced. This is the SDK's main known limitation — see SECURITY.md.

**Q: What if the RPC provider lies?**
A: Proofs reflect the RPC provider's data. Use a trusted provider endpoint.

**Q: Can I combine multiple rules?**
A: Yes. Generate multiple proofs and combine them at the application layer. Each proof is independent and verifiable.

**Q: What about wallet privacy?**
A: The proof contains only the rule result. The SDK does fetch and
compute over wallet data from your RPC provider to build the witness,
and the provider sees those queries.

**Q: How much gas does on-chain verification cost?**
A: Measure it against your deployed verifier and network; gas depends
on the verifier contract and calldata size.

**Q: Can this run on-chain natively?**
A: Proof generation happens off-chain. Verification happens on-chain. This is by design (privacy + efficiency).

---

## License

This project uses a **dual licensing model**:

### 📄 Apache 2.0 License
The following components are licensed under **Apache License 2.0**:
- SDK source code (`src/` directory)
- ZK circuits (`src/circuits/` directory)
- CLI tooling (`src/cli/` directory)
- Test infrastructure (`tests/` directory)
- Documentation (README.md, RULES.md, SECURITY.md)

**Use case:** Open-source usage, commercial integration, derivative works  
**Requirement:** Include Apache 2.0 license and provide attribution

### 📝 MIT License
The following components are licensed under **MIT License**:
- Smart contracts (`contracts/` directory)

**Use case:** Contract deployment, integration with verifiers, modification and distribution  
**Requirement:** Include MIT license and provide attribution

### How to Use

- **Using the SDK for eligibility checking?** → Apache 2.0 applies. Include `LICENSE-APACHE2.0`.
- **Deploying smart contracts?** → MIT applies. Include `LICENSE-MIT`.
- **Using both?** → Both licenses apply to their respective components.

See [LICENSE](./LICENSE), [LICENSE-APACHE2.0](./LICENSE-APACHE2.0), and [LICENSE-MIT](./LICENSE-MIT) for full license texts.

---

## Next Steps

🚀 **Start now:**
1. Clone the repo
2. `npm install`
3. Run `npm test` (build + offline security regression tests)
4. Integrate the SDK into your app

📖 **Learn more:**
- [RULES.md](./RULES.md) — Detailed rule specifications
- [SECURITY.md](./SECURITY.md) — Threat model and assumptions
- CLI: `npx zke --help`

Questions and bug reports go through GitHub issues. Security issues go
through private vulnerability reporting (see SECURITY.md).
