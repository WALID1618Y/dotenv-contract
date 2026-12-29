/**
 * Represents a single parsed assignment entry from a `.env` file.
 */
export interface EnvEntry {
  readonly key: string;
  readonly value: string;
  readonly line: number;
  readonly quote: "none" | "single" | "double" | "backtick";
}

/**
 * Diagnostic emitted while parsing `.env` content (duplicate keys, unterminated quotes, invalid lines).
 */
export interface ParseDiagnostic {
  readonly code: "DUPLICATE_KEY" | "UNTERMINATED_QUOTE" | "INVALID_LINE";
  readonly line: number;
  readonly key?: string;
  readonly message: string;
}

/**
 * Result returned by {@link parseDotenv}.
 */
export interface ParsedEnv {
  readonly values: Record<string, string>;
  readonly entries: ReadonlyArray<EnvEntry>;
  readonly linesByKey: Record<string, number>;
  readonly diagnostics: ReadonlyArray<ParseDiagnostic>;
}

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function decodeDoubleQuoted(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== "\\" || i + 1 >= raw.length) {
      out += ch ?? "";
      continue;
    }
    const next = raw[i + 1]!;
    i += 1;
    switch (next) {
      case "n":
        out += "\n";
        break;
      case "r":
        out += "\r";
        break;
      case "t":
        out += "\t";
        break;
      case "\\":
        out += "\\";
        break;
      case '"':
        out += '"';
        break;
      case "$":
        out += "$";
        break;
      default:
        out += `\\${next}`;
        break;
    }
  }
  return out;
}

function stripInlineComment(raw: string): string {
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "#" && (i === 0 || /\s/.test(raw[i - 1]!))) {
      return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

function findClosingQuote(content: string, startIndex: number, quoteChar: string): number {
  for (let i = startIndex; i < content.length; i += 1) {
    const ch = content[i];
    if (quoteChar === '"' && ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === quoteChar) {
      return i;
    }
  }
  return -1;
}

/**
 * Parses `.env`-style text cleanly while preserving key line numbers and parse diagnostics.
 *
 * Supports comments, optional `export ` prefixes, single/double/backtick quotes,
 * multiline quoted strings, escape sequences in double quotes, and duplicate-key warnings.
 */
export function parseDotenv(input: string): ParsedEnv {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const values: Record<string, string> = {};
  const entries: EnvEntry[] = [];
  const linesByKey: Record<string, number> = {};
  const diagnostics: ParseDiagnostic[] = [];

  let index = 0;
  let line = 1;

  while (index < normalized.length) {
    const startLine = line;
    let lineEnd = normalized.indexOf("\n", index);
    if (lineEnd === -1) {
      lineEnd = normalized.length;
    }

    const rawLine = normalized.slice(index, lineEnd);
    const trimmedStart = rawLine.trimStart();

    if (trimmedStart.length === 0 || trimmedStart.startsWith("#")) {
      index = lineEnd + 1;
      line += 1;
      continue;
    }

    const withoutExport = trimmedStart.startsWith("export ") && /^\s*export\s+/.test(trimmedStart)
      ? trimmedStart.replace(/^export\s+/, "")
      : trimmedStart;

    const eqPos = withoutExport.indexOf("=");
    if (eqPos === -1) {
      diagnostics.push({
        code: "INVALID_LINE",
        line: startLine,
        message: `Line ${startLine}: expected KEY=VALUE assignment.`,
      });
      index = lineEnd + 1;
      line += 1;
      continue;
    }

    const key = withoutExport.slice(0, eqPos).trim();
    if (!KEY_PATTERN.test(key)) {
      diagnostics.push({
        code: "INVALID_LINE",
        line: startLine,
        message: `Line ${startLine}: invalid variable name "${key}".`,
      });
      index = lineEnd + 1;
      line += 1;
      continue;
    }

    const afterEqInLine = withoutExport.slice(eqPos + 1).trimStart();
    let value: string;
    let quote: EnvEntry["quote"] = "none";

    if (
      afterEqInLine.startsWith('"') ||
      afterEqInLine.startsWith("'") ||
      afterEqInLine.startsWith("`")
    ) {
      const quoteChar = afterEqInLine[0]!;
      quote = quoteChar === '"' ? "double" : quoteChar === "'" ? "single" : "backtick";

      // Locate where the value opens inside `normalized` so multiline quotes advance `index` and `line` accurately.
      const eqOffsetInRawLine = rawLine.indexOf("=");
      const afterEqGlobal = index + eqOffsetInRawLine + 1;
      const openQuotePos = normalized.indexOf(quoteChar, afterEqGlobal);
      const closeQuotePos = findClosingQuote(normalized, openQuotePos + 1, quoteChar);

      if (closeQuotePos === -1) {
        diagnostics.push({
          code: "UNTERMINATED_QUOTE",
          line: startLine,
          key,
          message: `Line ${startLine}: unterminated quoted value for ${key}.`,
        });
        const rest = normalized.slice(openQuotePos + 1);
        value = quote === "double" ? decodeDoubleQuoted(rest) : rest;
        index = normalized.length;
        line += rest.split("\n").length - 1;
      } else {
        const inner = normalized.slice(openQuotePos + 1, closeQuotePos);
        value = quote === "double" ? decodeDoubleQuoted(inner) : inner;

        const nextNewline = normalized.indexOf("\n", closeQuotePos + 1);
        const endOfLogicalLine = nextNewline === -1 ? normalized.length : nextNewline;
        const consumed = normalized.slice(index, endOfLogicalLine);
        index = endOfLogicalLine + 1;
        line += consumed.split("\n").length;
      }
    } else {
      value = stripInlineComment(afterEqInLine);
      index = lineEnd + 1;
      line += 1;
    }

    if (Object.hasOwn(values, key)) {
      diagnostics.push({
        code: "DUPLICATE_KEY",
        line: startLine,
        key,
        message: `Line ${startLine}: duplicate key ${key} overrides earlier definition on line ${linesByKey[key]}.`,
      });
    }

    values[key] = value;
    linesByKey[key] = startLine;
    entries.push({ key, value, line: startLine, quote });
  }

  return { values, entries, linesByKey, diagnostics };
}

/**
 * Formats a `.env.example` line safely, quoting values when spaces or special characters are present.
 */
export function formatDotenvValue(value: string): string {
  if (value === "") {
    return "";
  }
  if (/[\s#"'`\\\r\n]/.test(value)) {
    const escaped = value
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n");
    return `"${escaped}"`;
  }
  return value;
}
