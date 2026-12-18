# Contributing

Thanks for your interest. This project is in beta and unaudited; careful
review is the most valuable contribution.

## Development setup

```bash
npm ci
npm run build          # tsc + copy/verify circuit assets
npm run test:security  # offline regression tests (no RPC key needed)
node dist/cli/index.js list-rules
```

`npm run test:chains` exercises live chains and needs `ALCHEMY_API_KEY`.

## Ground rules

- **Never commit compiled output under `src/`** (`.js`, `.d.ts`, maps).
  `dist/` is built, not committed.
- **Circuit changes are breaking.** Changing a `.circom` file requires
  recompiling wasm/zkey/verification key, regenerating the Solidity
  verifier, updating `src/circuits/manifest.json` hashes, and calling
  out the trusted-setup implications in the PR description.
- **No security claim without a test.** If a PR touches proof
  generation/verification, public signals, or the gate contract, add a
  case to `tests/security-regression.ts`.
- Keep PRs small and reviewable; one concern per PR.
- Do not add marketing claims (production-ready, audited, user counts)
  that are not verifiably true.

## Reporting security issues

Do not open a public issue. See [SECURITY.md](./SECURITY.md).
