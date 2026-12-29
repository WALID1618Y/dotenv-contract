import { formatDotenvValue, parseDotenv, type ParsedEnv } from "./parser.ts";
import type { EnvContract, EnvContractShape } from "./schema.ts";

export interface ParityFinding {
  readonly code: "MISSING_IN_ENV" | "EXTRA_IN_ENV" | "EMPTY_IN_ENV";
  readonly key: string;
  readonly message: string;
  readonly line?: number;
}

export interface ParityReport {
  readonly ok: boolean;
  readonly missingKeys: ReadonlyArray<string>;
  readonly extraKeys: ReadonlyArray<string>;
  readonly emptyKeys: ReadonlyArray<string>;
  readonly findings: ReadonlyArray<ParityFinding>;
}

export interface ParityOptions {
  readonly allowExtra?: boolean;
  readonly allowEmptyKeys?: ReadonlyArray<string>;
}

/**
 * Compares target `.env` content against a reference `.env.example` content.
 */
export function checkParity(
  envInput: string | ParsedEnv,
  exampleInput: string | ParsedEnv,
  options: ParityOptions = {},
): ParityReport {
  const envParsed = typeof envInput === "string" ? parseDotenv(envInput) : envInput;
  const exampleParsed = typeof exampleInput === "string" ? parseDotenv(exampleInput) : exampleInput;

  const allowExtra = options.allowExtra ?? true;
  const allowEmpty = new Set(options.allowEmptyKeys ?? []);

  const missingKeys: string[] = [];
  const extraKeys: string[] = [];
  const emptyKeys: string[] = [];
  const findings: ParityFinding[] = [];

  for (const key of Object.keys(exampleParsed.values)) {
    if (!Object.hasOwn(envParsed.values, key)) {
      missingKeys.push(key);
      const line = exampleParsed.linesByKey[key];
      findings.push({
        code: "MISSING_IN_ENV",
        key,
        message: `Key ${key} is defined in .env.example${line !== undefined ? ` (line ${line})` : ""} but missing from .env.`,
        ...(line !== undefined ? { line } : {}),
      });
      continue;
    }

    const val = envParsed.values[key] ?? "";
    const exampleVal = exampleParsed.values[key] ?? "";
    if (val === "" && exampleVal !== "" && !allowEmpty.has(key)) {
      emptyKeys.push(key);
      const line = envParsed.linesByKey[key];
      findings.push({
        code: "EMPTY_IN_ENV",
        key,
        message: `Key ${key} is empty in .env but has an expected value in .env.example.`,
        ...(line !== undefined ? { line } : {}),
      });
    }
  }

  if (!allowExtra) {
    for (const key of Object.keys(envParsed.values)) {
      if (!Object.hasOwn(exampleParsed.values, key)) {
        extraKeys.push(key);
        const line = envParsed.linesByKey[key];
        findings.push({
          code: "EXTRA_IN_ENV",
          key,
          message: `Key ${key} exists in .env but is missing from .env.example.`,
          ...(line !== undefined ? { line } : {}),
        });
      }
    }
  }

  return {
    ok: findings.length === 0,
    missingKeys,
    extraKeys,
    emptyKeys,
    findings,
  };
}

export interface SecretPatternMatch {
  readonly rule: string;
}

const KNOWN_SECRET_PATTERNS: ReadonlyArray<{ readonly rule: string; readonly regex: RegExp }> = [
  { rule: "AWS access key", regex: /^AKIA[0-9A-Z]{16}$/ },
  { rule: "GitHub personal access token", regex: /^(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}$/ },
  { rule: "GitHub fine-grained token", regex: /^github_pat_[A-Za-z0-9_]{20,}$/ },
  { rule: "Stripe secret key", regex: /^sk_(?:live|test)_[A-Za-z0-9]{16,}$/ },
  { rule: "Slack bot/user token", regex: /^xox[baprs]-[A-Za-z0-9-]{16,}$/ },
  { rule: "OpenAI / Anthropic API key", regex: /^sk-(?:ant-)?[A-Za-z0-9_-]{20,}$/ },
  { rule: "Google API key", regex: /^AIza[0-9A-Za-z_-]{35}$/ },
  { rule: "PEM private key", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { rule: "JWT token", regex: /^eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/ },
];

const PLACEHOLDER_VALUE_HINTS =
  /^(?:|your[_-].*|example.*|placeholder.*|changeme|change[_-]?me|replace[_-]?me|todo|dummy|xxx+|test|dev|localhost|postgres:\/\/user:pass@localhost.*)$/i;

/**
 * Checks whether a value resembles a real credential rather than a safe example placeholder.
 */
export function detectPotentialSecret(value: string): SecretPatternMatch | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0 || PLACEHOLDER_VALUE_HINTS.test(trimmed)) {
    return undefined;
  }
  for (const entry of KNOWN_SECRET_PATTERNS) {
    if (entry.regex.test(trimmed)) {
      return { rule: entry.rule };
    }
  }
  return undefined;
}

export interface ExampleAuditFinding {
  readonly code: "POTENTIAL_SECRET" | "DUPLICATE_KEY" | "UNTERMINATED_QUOTE" | "INVALID_LINE";
  readonly line: number;
  readonly key?: string;
  readonly message: string;
}

export interface ExampleAuditReport {
  readonly ok: boolean;
  readonly findings: ReadonlyArray<ExampleAuditFinding>;
}

/**
 * Audits `.env.example` text for leaked tokens/keys and syntax problems before committing.
 */
export function auditExampleFile(exampleContent: string): ExampleAuditReport {
  const parsed = parseDotenv(exampleContent);
  const findings: ExampleAuditFinding[] = [];

  for (const diag of parsed.diagnostics) {
    findings.push({
      code: diag.code,
      line: diag.line,
      ...(diag.key !== undefined ? { key: diag.key } : {}),
      message: diag.message,
    });
  }

  for (const entry of parsed.entries) {
    const match = detectPotentialSecret(entry.value);
    if (match !== undefined) {
      findings.push({
        code: "POTENTIAL_SECRET",
        line: entry.line,
        key: entry.key,
        message: `Line ${entry.line}: ${entry.key} in .env.example looks like a real ${match.rule}; replace with a placeholder.`,
      });
    }
  }

  return {
    ok: findings.length === 0,
    findings,
  };
}

/**
 * Generates a clean `.env.example` string from a {@link EnvContract}, omitting real secrets.
 */
export function generateExample<S extends EnvContractShape>(contract: EnvContract<S>): string {
  const lines: string[] = [];

  for (const [key, spec] of Object.entries(contract.schema)) {
    const metaParts: string[] = [spec.kind];
    metaParts.push(spec.optional ? "optional" : "required");
    if (spec.secret) {
      metaParts.push("secret");
    }
    if (spec.kind === "enum" && spec.values !== undefined) {
      metaParts.push(`allowed: ${spec.values.join(" | ")}`);
    }

    const commentPrefix = spec.description !== undefined ? `${spec.description} ` : "";
    lines.push(`# ${commentPrefix}(${metaParts.join(", ")})`);

    let placeholder = "";
    if (spec.example !== undefined) {
      placeholder = spec.example;
    } else if (spec.hasDefault && !spec.secret && spec.defaultValue !== undefined) {
      placeholder =
        spec.kind === "json" ? JSON.stringify(spec.defaultValue) : String(spec.defaultValue);
    } else if (spec.secret) {
      placeholder = `your_${key.toLowerCase()}`;
    } else if (spec.kind === "enum" && spec.values !== undefined && spec.values[0] !== undefined) {
      placeholder = spec.values[0];
    } else if (spec.kind === "port") {
      placeholder = "3000";
    } else if (spec.kind === "url") {
      placeholder = "https://example.com";
    }

    lines.push(`${key}=${formatDotenvValue(placeholder)}`);
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * Creates a deterministic redactor function that masks sensitive values inside logs and errors.
 */
export function createRedactor(
  secrets: ReadonlyArray<string>,
  replacement = "[REDACTED]",
): (text: string) => string {
  const uniqueNonEmpty = [...new Set(secrets.filter((s) => s.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  if (uniqueNonEmpty.length === 0) {
    return (text) => text;
  }
  return (text: string) => {
    let masked = text;
    for (const secret of uniqueNonEmpty) {
      masked = masked.split(secret).join(replacement);
    }
    return masked;
  };
}
