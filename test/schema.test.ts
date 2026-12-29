import assert from "node:assert/strict";
import test from "node:test";
import {
  assertValidEnv,
  defineContract,
  env,
  parseContractJson,
  parseDurationMs,
  validateEnv,
} from "../src/schema.ts";

test("parseDurationMs supports common units and rejects invalid strings", () => {
  assert.equal(parseDurationMs("500ms"), 500);
  assert.equal(parseDurationMs("30s"), 30_000);
  assert.equal(parseDurationMs("5m"), 300_000);
  assert.equal(parseDurationMs("1.5h"), 5_400_000);
  assert.equal(parseDurationMs("2d"), 172_800_000);
  assert.equal(parseDurationMs("-5s"), undefined);
  assert.equal(parseDurationMs("fast"), undefined);
});

test("validateEnv coerces typed fields, applies defaults, and withholds secrets from errors", () => {
  const contract = defineContract({
    NODE_ENV: env.enum(["development", "test", "production"], { default: "development" }),
    PORT: env.port({ default: 3000 }),
    WORKERS: env.integer({ min: 1, max: 64 }),
    RATIO: env.number({ min: 0, max: 1 }),
    ENABLE_METRICS: env.boolean(),
    DATABASE_URL: env.url({ protocols: ["postgres:", "postgresql:"], secret: true }),
    ADMIN_EMAIL: env.email({ optional: true }),
    FLAGS: env.json<{ readonly beta: boolean }>(),
    TIMEOUT: env.duration(),
  });

  const okResult = validateEnv(contract, {
    WORKERS: "4",
    RATIO: "0.75",
    ENABLE_METRICS: "yes",
    DATABASE_URL: "postgres://user:super_secret_pw@localhost:5432/db",
    FLAGS: '{"beta":true}',
    TIMEOUT: "15s",
  });

  assert.equal(okResult.ok, true);
  if (okResult.ok) {
    assert.equal(okResult.values.NODE_ENV, "development");
    assert.equal(okResult.values.PORT, 3000);
    assert.equal(okResult.values.WORKERS, 4);
    assert.equal(okResult.values.RATIO, 0.75);
    assert.equal(okResult.values.ENABLE_METRICS, true);
    assert.equal(okResult.values.ADMIN_EMAIL, undefined);
    assert.deepEqual(okResult.values.FLAGS, { beta: true });
    assert.equal(okResult.values.TIMEOUT, 15_000);
    assert.deepEqual(okResult.secretValues, ["postgres://user:super_secret_pw@localhost:5432/db"]);
  }

  const badResult = validateEnv(
    contract,
    {
      PORT: "99999",
      WORKERS: "1.5",
      RATIO: "2",
      ENABLE_METRICS: "maybe",
      DATABASE_URL: "http://super-sensitive-token-value.example",
      FLAGS: "{bad",
      TIMEOUT: "10x",
      UNEXPECTED: "1",
    },
    { allowExtra: false, linesByKey: { PORT: 1, UNEXPECTED: 8 } },
  );

  assert.equal(badResult.ok, false);
  const renderedErrors = badResult.issues.map((i) => i.message).join("\n");
  assert.ok(!renderedErrors.includes("super-sensitive-token-value"), "must never leak secret values");
  assert.ok(badResult.issues.some((i) => i.key === "PORT" && i.line === 1));
  assert.ok(badResult.issues.some((i) => i.key === "UNEXPECTED" && i.code === "EXTRA_KEY" && i.line === 8));
});

test("assertValidEnv throws descriptive errors and parseContractJson loads JSON contracts", () => {
  const contract = parseContractJson({
    APP_NAME: { type: "string", nonEmpty: true },
    PORT: { type: "port", default: 8080 },
    MODE: { type: "enum", values: ["fast", "safe"] },
  });

  const valid = assertValidEnv(contract, { APP_NAME: "api", MODE: "safe" });
  assert.equal(valid.PORT, 8080);

  assert.throws(
    () => assertValidEnv(contract, { APP_NAME: "   ", MODE: "invalid" }),
    /Environment contract validation failed:/,
  );
});
