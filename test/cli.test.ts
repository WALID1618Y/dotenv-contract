import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runCli } from "../src/cli.ts";

function makeCaptureIo(cwd: string) {
  let stdout = "";
  let stderr = "";
  return {
    io: {
      cwd,
      stdout: (chunk: string) => {
        stdout += chunk;
      },
      stderr: (chunk: string) => {
        stderr += chunk;
      },
    },
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

test("CLI check, generate, and audit-example workflows", () => {
  const dir = mkdtempSync(join(tmpdir(), "dotenv-contract-cli-"));
  try {
    writeFileSync(
      join(dir, "env.contract.json"),
      JSON.stringify({
        PORT: { type: "port", default: 3000 },
        LOG_LEVEL: { type: "enum", values: ["info", "error"], default: "info" },
        API_SECRET: { type: "string", secret: true, nonEmpty: true },
      }),
      "utf8",
    );

    const genCap = makeCaptureIo(dir);
    assert.equal(runCli(["generate", "--out", ".env.example"], genCap.io), 0);
    const exampleText = readFileSync(join(dir, ".env.example"), "utf8");
    assert.ok(exampleText.includes("API_SECRET=your_api_secret"));

    writeFileSync(join(dir, ".env"), "PORT=4000\nLOG_LEVEL=info\nAPI_SECRET=local-dev-secret\n", "utf8");
    const okCap = makeCaptureIo(dir);
    assert.equal(runCli(["check", "--strict-extra"], okCap.io), 0);
    assert.ok(okCap.getStdout().includes("all checks passed"));

    writeFileSync(join(dir, ".env"), "PORT=bad\nEXTRA=1\n", "utf8");
    const ghCap = makeCaptureIo(dir);
    assert.equal(runCli(["check", "--strict-extra", "--format", "github"], ghCap.io), 1);
    assert.ok(ghCap.getStdout().includes("::error file=.env"));

    const fakeStripe = "sk_live_" + "1234567890abcdef1234";
    writeFileSync(join(dir, ".env.example"), `API_SECRET=${fakeStripe}\n`, "utf8");
    const auditCap = makeCaptureIo(dir);
    assert.equal(runCli(["audit-example", "--format", "json"], auditCap.io), 1);
    const parsedAudit = JSON.parse(auditCap.getStdout()) as { ok: boolean; count: number };
    assert.equal(parsedAudit.ok, false);
    assert.equal(parsedAudit.count, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
