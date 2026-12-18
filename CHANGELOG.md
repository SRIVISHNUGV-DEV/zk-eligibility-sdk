# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning follows [Semantic Versioning](https://semver.org/) once 1.0.0 ships.
Pre-1.0 beta releases may contain breaking changes.

## [Unreleased]

### Security
- `verifyProof` and `EligibilityGate.verifyEligibility` now reject proofs
  whose public signals assert a false statement (`["0"]`). Previously a
  cryptographically valid proof of ineligibility verified as valid.
- Documented the private-input limitation: circuit inputs (wallet facts
  and thresholds) are private, so a proof alone does not bind to a
  wallet or threshold. See SECURITY.md before integrating.

### Fixed
- `submitProofOnChain` / `zkesdk submit` now accept raw snarkjs proofs
  (`pi_a/pi_b/pi_c`) and convert them (including the `pi_b` swap).
- Outbound tx count paginates past Alchemy's 1000-transfer page cap;
  `MIN_ACTIVITY` thresholds above 1000 were previously unreachable.
- RPC failures surface as `RPC_ERROR` instead of `NO_ACTIVITY`.
- Unknown rule IDs return `INVALID_PARAMS`, not `INTERNAL_ERROR`.
- `tokenhold.circom` syntax error (`min-valid_block`).
- Broken `test:all` script (referenced a deleted file) replaced.
- Renamed `ZKEligibiltySDK.ts` to `ZKEligibilitySDK.ts`.
- Removed compiled `.js`/`.d.ts` artifacts committed under `src/`.

### Added
- CI workflow (build, security regression tests, pack dry-run, CLI smoke).
- `EligibilityGate.transferOwnership`.
- `toSolidityProof` export; package metadata (engines, repository, keywords).

### Changed
- Library entry point no longer loads `dotenv` as a side effect; the CLI
  still does. Load env vars in your application if needed.
- `onboard()` runs the five rules in parallel.
- Documentation updated for current beta status and security model.

## [1.0.0-beta.9]
- Five eligibility rules, CLI, EligibilityGate contract, multi-chain
  (Ethereum, Polygon, Arbitrum) via Alchemy.
