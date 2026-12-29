import assert from "node:assert/strict";
import test from "node:test";
import {
  auditExampleFile,
  checkParity,
  createRedactor,
  detectPotentialSecret,
  generateExample,
} from "../src/audit.ts";
import { defineContract, env } from "../src/schema.ts";

test("checkParity detects missing, empty, and extra environment variables", () => {
  const example = [
    "PORT=3000",
    "DATABASE_URL=postgres://localhost:5432/app",
    "OPTIONAL_NOTE=",
  ].join("\n");

  const actual = [
    "PORT=8080",
    "OPTIONAL_NOTE=",
    "DEBUG_TOKEN=1",
  ].join("\n");

  const relaxed = checkParity(actual, example, { allowExtra: true });
  assert.equal(relaxed.ok, false);
  assert.deepEqual(relaxed.missingKeys, ["DATABASE_URL"]);
  assert.deepEqual(relaxed.extraKeys, []);

  const strict = checkParity(`${actual}\nDATABASE_URL=`, example, { allowExtra: false });
  assert.equal(strict.ok, false);
  assert.deepEqual(strict.missingKeys, []);
  assert.deepEqual(strict.emptyKeys, ["DATABASE_URL"]);
  assert.deepEqual(strict.extraKeys, ["DEBUG_TOKEN"]);
});

test("auditExampleFile detects real-looking tokens while allowing placeholders", () => {
  assert.equal(detectPotentialSecret("your_github_token_here"), undefined);
  assert.equal(detectPotentialSecret("sk_live_abcdefghijklmnop1234")?.rule, "Stripe secret key");

  const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";
  const fakeGhToken = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2";
  const report = auditExampleFile(
    `GITHUB_TOKEN=your_github_token\nLIVE_GH=${fakeGhToken}\nAWS_KEY=${fakeAwsKey}\n`,
  );

  assert.equal(report.ok, false);
  assert.deepEqual(
    report.findings.map((f) => f.key),
    ["LIVE_GH", "AWS_KEY"],
  );
});

test("generateExample and createRedactor avoid secret disclosure", () => {
  const contract = defineContract({
    PORT: env.port({ default: 3000, description: "HTTP port" }),
    API_KEY: env.string({ secret: true, default: "never-emit-me" }),
    LOG_LEVEL: env.enum(["debug", "info", "error"], { default: "info" }),
  });

  const exampleText = generateExample(contract);
  assert.ok(exampleText.includes("PORT=3000"));
  assert.ok(exampleText.includes("API_KEY=your_api_key"));
  assert.ok(!exampleText.includes("never-emit-me"));

  const redact = createRedactor(["tok_short", "tok_short_and_longer"]);
  assert.equal(
    redact("using tok_short_and_longer and tok_short"),
    "using [REDACTED] and [REDACTED]",
  );
});
