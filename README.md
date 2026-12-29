# dotenv-contract

Zero-dependency `.env` parser, typed contract validator, `.env` ↔ `.env.example` drift checker, and leaked-secret auditor for Node.js (`>=20`) and TypeScript.

## Features

- **Strict typed schema inference (`InferContract<T>`):** Validate `string`, `number`, `integer`, `port`, `boolean`, `url` (with protocol allowlist), `email`, `json`, `enum`, and `duration` (`30s`, `5m`, `2h`) with zero runtime dependencies.
- **Line-aware `.env` parser:** Handles `export KEY=VALUE`, inline comments, escape sequences, multiline quoted strings, and reports duplicate keys or unterminated quotes with exact line numbers.
- **Drift & secret auditing:** Compare `.env` against `.env.example` for missing/empty/extra keys, generate safe `.env.example` templates from a contract, and catch accidental tokens (`ghp_...`, `sk_live_...`, `AKIA...`, `sk-ant-...`, JWTs, PEM keys) committed into `.env.example`.
- **Secret-safe reporting & redaction:** Validation errors never echo secret values, and `createRedactor()` masks sensitive values in logs.
- **CLI for local & CI:** Supports `text`, `json`, and `github` (`::error file=...,line=...::`) annotations.

## Installation

```bash
npm install dotenv-contract
```

## Quick Start (TypeScript / Node.js)

```ts
import { assertValidEnv, createRedactor, defineContract, env } from "dotenv-contract";

const contract = defineContract({
  NODE_ENV: env.enum(["development", "test", "production"], {
    default: "development",
  }),
  PORT: env.port({ default: 3000 }),
  DATABASE_URL: env.url({
    protocols: ["postgres:", "postgresql:"],
    secret: true,
  }),
  REQUEST_TIMEOUT: env.duration({ default: 5000 }),
  FEATURE_FLAGS: env.json<{ readonly beta: boolean }>({ optional: true }),
});

const config = assertValidEnv(contract, process.env);
// config.PORT is `number`
// config.NODE_ENV is `"development" | "test" | "production"`
// config.FEATURE_FLAGS is `{ readonly beta: boolean } | undefined`

const redact = createRedactor([config.DATABASE_URL]);
console.log(redact(`Connected to ${config.DATABASE_URL}`));
// -> "Connected to [REDACTED]"
```

## CLI Usage

```bash
# Check .env against .env.example and/or env.contract.json
npx dotenv-contract check --env .env --example .env.example --contract env.contract.json

# Fail on undocumented keys and emit GitHub Actions annotations
npx dotenv-contract check --strict-extra --format github

# Scan .env.example before committing to ensure no real credentials leaked
npx dotenv-contract audit-example --example .env.example

# Generate .env.example from env.contract.json
npx dotenv-contract generate --contract env.contract.json --out .env.example
```

## `env.contract.json` Example

```json
{
  "PORT": { "type": "port", "default": 3000, "description": "HTTP listen port" },
  "DATABASE_URL": {
    "type": "url",
    "protocols": ["postgres:", "postgresql:"],
    "secret": true,
    "example": "postgres://user:pass@localhost:5432/app"
  },
  "LOG_LEVEL": {
    "type": "enum",
    "values": ["debug", "info", "warn", "error"],
    "default": "info"
  }
}
```

## License

[MIT](LICENSE) © 2026 WALID1618Y
