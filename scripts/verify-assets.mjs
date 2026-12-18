import fs from "fs";
import crypto from "crypto";
import path from "path";

const requiredFiles = [
  path.resolve("dist", "circuits", "manifest.json"),
];

const manifest = path.resolve("dist", "circuits", "manifest.json");
if (fs.existsSync(manifest)) {
  const parsed = JSON.parse(fs.readFileSync(manifest, "utf-8"));
  for (const ruleId of Object.keys(parsed)) {
    const circom = parsed[ruleId]?.circom;
    const dir = typeof circom === "string" ? circom.split("/")[0] : null;
    if (typeof dir === "string" && dir.length > 0) {
      const lower = dir.toLowerCase();
      requiredFiles.push(path.resolve("dist", "circuits", dir, `${lower}_final.zkey`));
      requiredFiles.push(path.resolve("dist", "circuits", dir, "verification_key.json"));
      requiredFiles.push(path.resolve("dist", "circuits", dir, `${lower}_js`, `${lower}.wasm`));
      if (typeof circom === "string") {
        requiredFiles.push(path.resolve("dist", "circuits", circom));
      }
      // Manifest hashes must match the shipped artifacts.
      const hashes = [
        [path.resolve("dist", "circuits", dir, `${lower}_js`, `${lower}.wasm`), parsed[ruleId]?.wasmHash],
        [path.resolve("dist", "circuits", dir, `${lower}_final.zkey`), parsed[ruleId]?.zkeyHash],
        [path.resolve("dist", "circuits", dir, "verification_key.json"), parsed[ruleId]?.verificationKeyHash],
      ];
      for (const [file, expected] of hashes) {
        if (typeof expected === "string" && fs.existsSync(file)) {
          const actual = "sha256:" + crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
          if (actual !== expected.toLowerCase()) {
            throw new Error(`Circuit asset hash mismatch: ${file}`);
          }
        }
      }
    }
  }
}

const missing = requiredFiles.filter((file) => !fs.existsSync(file));
if (missing.length > 0) {
  throw new Error(`Missing required circuit assets:\n${missing.join("\n")}`);
}

console.log(`Verified ${requiredFiles.length} circuit assets.`);
