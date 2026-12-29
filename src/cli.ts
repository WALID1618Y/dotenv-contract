#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { auditExampleFile, checkParity, generateExample } from "./audit.ts";
import { parseDotenv } from "./parser.ts";
import { parseContractJson, validateEnv } from "./schema.ts";

export interface CliIo {
  readonly cwd: string;
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
}

export interface CliFinding {
  readonly source: string;
  readonly file: string;
  readonly line?: number;
  readonly code: string;
  readonly message: string;
}

type OutputFormat = "text" | "json" | "github";

const HELP_TEXT = `dotenv-contract — Validate .env files against contracts and .env.example

Usage:
  dotenv-contract check [options]
  dotenv-contract audit-example [options]
  dotenv-contract generate [options]

Options:
  --env <path>         Path to target .env file (default: .env)
  --example <path>     Path to reference .env.example file (default: .env.example)
  --contract <path>    Path to JSON contract file (optional, default if present: env.contract.json)
  --out <path>         Output file path for generate (default: stdout)
  --strict-extra       Fail if .env defines keys absent from example/contract
  --format <fmt>       Output format: text | json | github (default: text)
  -h, --help           Show this help message
`;

interface ParsedArgs {
  readonly command: string | undefined;
  readonly flags: ReadonlyMap<string, string | boolean>;
}

function parseArgs(argv: ReadonlyArray<string>): ParsedArgs {
  const flags = new Map<string, string | boolean>();
  let command: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token === "-h" || token === "--help") {
      flags.set("help", true);
      continue;
    }
    if (token === "--strict-extra") {
      flags.set("strict-extra", true);
      continue;
    }
    if (token.startsWith("--")) {
      const name = token.slice(2);
      const eqIdx = name.indexOf("=");
      if (eqIdx !== -1) {
        flags.set(name.slice(0, eqIdx), name.slice(eqIdx + 1));
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error(`Flag --${name} requires a value.`);
      }
      flags.set(name, next);
      i += 1;
      continue;
    }
    if (command === undefined) {
      command = token;
    } else {
      throw new Error(`Unexpected positional argument "${token}".`);
    }
  }

  return { command, flags };
}

function getStringFlag(flags: ReadonlyMap<string, string | boolean>, name: string): string | undefined {
  const val = flags.get(name);
  return typeof val === "string" ? val : undefined;
}

function renderFindings(findings: ReadonlyArray<CliFinding>, format: OutputFormat): string {
  if (format === "json") {
    return JSON.stringify({ ok: findings.length === 0, count: findings.length, findings }, null, 2);
  }
  if (format === "github") {
    return findings
      .map((f) => {
        const loc = f.line !== undefined ? `file=${f.file},line=${f.line}` : `file=${f.file}`;
        return `::error ${loc}::[${f.code}] ${f.message}`;
      })
      .join("\n");
  }
  if (findings.length === 0) {
    return "dotenv-contract: all checks passed.";
  }
  return findings
    .map((f) => {
      const loc = f.line !== undefined ? `${f.file}:${f.line}` : f.file;
      return `✖ ${loc} [${f.code}] ${f.message}`;
    })
    .join("\n");
}

function readUtf8OrFail(absPath: string, displayPath: string): string {
  if (!existsSync(absPath)) {
    throw new Error(`File not found: ${displayPath}`);
  }
  return readFileSync(absPath, "utf8");
}

/**
 * Runs the `dotenv-contract` CLI and returns the exit code (`0` pass, `1` check failure, `2` usage/IO error).
 */
export function runCli(
  argv: ReadonlyArray<string>,
  io: CliIo = {
    cwd: process.cwd(),
    stdout: (chunk) => process.stdout.write(chunk),
    stderr: (chunk) => process.stderr.write(chunk),
  },
): number {
  let parsedArgs: ParsedArgs;
  try {
    parsedArgs = parseArgs(argv);
  } catch (error) {
    io.stderr(`Error: ${error instanceof Error ? error.message : String(error)}\n\n${HELP_TEXT}`);
    return 2;
  }

  if (parsedArgs.flags.get("help") === true || parsedArgs.command === undefined) {
    io.stdout(HELP_TEXT);
    return 0;
  }

  const formatRaw = getStringFlag(parsedArgs.flags, "format") ?? "text";
  if (formatRaw !== "text" && formatRaw !== "json" && formatRaw !== "github") {
    io.stderr(`Error: unsupported --format "${formatRaw}". Use text, json, or github.\n`);
    return 2;
  }
  const format: OutputFormat = formatRaw;
  const strictExtra = parsedArgs.flags.get("strict-extra") === true;

  try {
    if (parsedArgs.command === "audit-example") {
      const exampleRel = getStringFlag(parsedArgs.flags, "example") ?? ".env.example";
      const exampleContent = readUtf8OrFail(resolve(io.cwd, exampleRel), exampleRel);
      const report = auditExampleFile(exampleContent);
      const findings: CliFinding[] = report.findings.map((f) => ({
        source: "audit-example",
        file: exampleRel,
        line: f.line,
        code: f.code,
        message: f.message,
      }));
      const output = renderFindings(findings, format);
      if (output.length > 0) {
        io.stdout(`${output}\n`);
      }
      return report.ok ? 0 : 1;
    }

    if (parsedArgs.command === "generate") {
      const contractRel = getStringFlag(parsedArgs.flags, "contract") ?? "env.contract.json";
      const rawJson = JSON.parse(readUtf8OrFail(resolve(io.cwd, contractRel), contractRel)) as unknown;
      const contract = parseContractJson(rawJson);
      const generated = generateExample(contract);
      const outRel = getStringFlag(parsedArgs.flags, "out");
      if (outRel !== undefined) {
        writeFileSync(resolve(io.cwd, outRel), generated, "utf8");
        io.stdout(`Generated ${outRel}\n`);
      } else {
        io.stdout(generated);
      }
      return 0;
    }

    if (parsedArgs.command === "check") {
      const envRel = getStringFlag(parsedArgs.flags, "env") ?? ".env";
      const exampleRel = getStringFlag(parsedArgs.flags, "example");
      const contractRel = getStringFlag(parsedArgs.flags, "contract");

      const effectiveExampleRel =
        exampleRel ?? (existsSync(resolve(io.cwd, ".env.example")) ? ".env.example" : undefined);
      const effectiveContractRel =
        contractRel ?? (existsSync(resolve(io.cwd, "env.contract.json")) ? "env.contract.json" : undefined);

      if (effectiveExampleRel === undefined && effectiveContractRel === undefined) {
        throw new Error(
          "Neither --example nor --contract was provided (and neither .env.example nor env.contract.json exists).",
        );
      }

      const envContent = readUtf8OrFail(resolve(io.cwd, envRel), envRel);
      const parsedEnv = parseDotenv(envContent);
      const findings: CliFinding[] = [];

      for (const diag of parsedEnv.diagnostics) {
        findings.push({
          source: "parse",
          file: envRel,
          line: diag.line,
          code: diag.code,
          message: diag.message,
        });
      }

      if (effectiveExampleRel !== undefined) {
        const exampleContent = readUtf8OrFail(resolve(io.cwd, effectiveExampleRel), effectiveExampleRel);
        const parity = checkParity(parsedEnv, exampleContent, { allowExtra: !strictExtra });
        for (const f of parity.findings) {
          findings.push({
            source: "parity",
            file: f.code === "MISSING_IN_ENV" ? effectiveExampleRel : envRel,
            ...(f.line !== undefined ? { line: f.line } : {}),
            code: f.code,
            message: f.message,
          });
        }
        const exampleAudit = auditExampleFile(exampleContent);
        for (const f of exampleAudit.findings) {
          if (f.code === "POTENTIAL_SECRET") {
            findings.push({
              source: "audit-example",
              file: effectiveExampleRel,
              line: f.line,
              code: f.code,
              message: f.message,
            });
          }
        }
      }

      if (effectiveContractRel !== undefined) {
        const rawJson = JSON.parse(
          readUtf8OrFail(resolve(io.cwd, effectiveContractRel), effectiveContractRel),
        ) as unknown;
        const contract = parseContractJson(rawJson);
        const validation = validateEnv(contract, parsedEnv.values, {
          linesByKey: parsedEnv.linesByKey,
          allowExtra: !strictExtra,
        });
        for (const issue of validation.issues) {
          findings.push({
            source: "contract",
            file: envRel,
            ...(issue.line !== undefined ? { line: issue.line } : {}),
            code: issue.code,
            message: issue.message,
          });
        }
      }

      const output = renderFindings(findings, format);
      if (output.length > 0) {
        io.stdout(`${output}\n`);
      }
      return findings.length === 0 ? 0 : 1;
    }

    io.stderr(`Error: unknown command "${parsedArgs.command}".\n\n${HELP_TEXT}`);
    return 2;
  } catch (error) {
    io.stderr(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  process.exitCode = runCli(process.argv.slice(2));
}
