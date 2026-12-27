import { spawnSync } from "node:child_process";

const tests = [
  "release-schema.test.mjs", "auth-flow.test.mjs", "home-manager.test.mjs",
  "request-origin.test.mjs", "web-push.test.mjs", "presentation.test.mjs", "auth-capabilities.test.mjs", "v3-release-db.mjs",
  "production-security-db.mjs", "least-privilege-db.mjs", "home-manager-db.mjs", "two-sided-workflow-db.mjs",
  "v3-booking-db.mjs", "v3-provider-matching-db.mjs", "request-media-db.mjs",
  "web-push-db.mjs", "v3-family-sharing-db.mjs", "v3-auth-safety.test.mjs", "v3-payment-db.mjs",
  "whatsapp-verification.test.mjs", "whatsapp-signup-db.mjs",
];
let failed = 0;
for (const file of tests) {
  console.info(`\nRunning ${file}`);
  const result = spawnSync(process.execPath, [`tests/${file}`], { stdio: "inherit", env: process.env });
  if (result.error || result.status !== 0) {
    failed++;
    if (result.error) console.error(result.error.message);
  }
}
console.info(`\n${tests.length-failed}/${tests.length} test scripts passed.`);
process.exitCode = failed ? 1 : 0;
