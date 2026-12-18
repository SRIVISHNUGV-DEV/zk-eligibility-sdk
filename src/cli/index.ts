#!/usr/bin/env node

import "dotenv/config";
import { listRulesCommand } from "./commands/listRules";
import { proveCommand } from "./commands/prove";
import { verifyCommand } from "./commands/verify";

async function main() {
  const [, , command, ...args] = process.argv;

  try {
    switch (command) {
      case "list-rules":
        await listRulesCommand();
        break;

      case "prove":
        await proveCommand(args);
        break;

      case "onboard":
        const { onboardCommand } = await import("./commands/onboard");
        await onboardCommand(args);
        break;

      case "verify":
        await verifyCommand(args);
        break;

      case "submit":
        // Submit a proof on-chain (requires PROVIDER_URL and PRIVATE_KEY in env)
        // Usage: zke submit <RULE_NAME_OR_ID> <proof.json> <public.json> <GATE_ADDRESS> [nonce] [expiryBlock]
        const { submitCommand } = await import('./commands/submit');
        await submitCommand(args);
        break;

      case "--help":
      case "-h":
      case undefined:
        printHelp();
        break;

      default:
        printHelp();
        process.exitCode = 1;
    }
  } catch (err: any) {
    console.error("❌ CLI Error:", err.message ?? err);
    process.exit(1);
  }
  // snarkjs/ffjavascript worker threads otherwise keep the CLI alive
  // after proving or verifying.
  process.exit(process.exitCode ?? 0);
}

function printHelp() {
  console.log(`
ZK Eligibility SDK CLI

Usage:
  npx zke list-rules

  npx zke prove <RULE_ID> <WALLET> "<PARAMS_JSON>"
    Example:
      zke prove MIN_ACTIVITY 0xabc "{\\"minTx\\":10}"

  npx zke onboard <WALLET> <params.json | inline JSON>
    Example:
      zke onboard 0xabc "./onboard-params.json"

  npx zke verify <RULE_ID> <proof.json> <public.json>

  npx zke submit <RULE_ID> <proof.json> <public.json> <GATE_ADDRESS> [nonce] [expiryBlock]

Commands:
  list-rules     List all supported eligibility rules
  prove          Generate a zero-knowledge proof
  onboard        Run all rules and return onboarding decision
  verify         Verify a proof (off-chain)
  submit         Submit a proof on-chain (needs PROVIDER_URL + PRIVATE_KEY)

Notes:
  - PARAMS_JSON must be valid JSON
  - On Windows / PowerShell, JSON must be escaped
`);
}

main();
