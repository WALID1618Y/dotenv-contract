# dotenv-contract

[![CI](https://github.com/WALID1618Y/dotenv-contract/actions/workflows/ci.yml/badge.svg)](https://github.com/WALID1618Y/dotenv-contract/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/dotenv-contract)](https://www.npmjs.com/package/dotenv-contract)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

Zero-dependency `.env` parser, typed contract validator, `.env` ↔ `.env.example` drift checker, and leaked-secret auditor for Node.js (`>=20`) and TypeScript.

## Why `dotenv-contract`?

- **Zero runtime dependencies** — small tarball (~23 kB unpacked library + types), works anywhere Node `>=20` runs.
- **Full TypeScript inference (`InferContract<T>`)** — validate `string`, `number`, `integer`, `port`, `boolean`, `url` (with protocol allowlist), `email`, `json`, `enum`, and `duration` (`30s`, `5m`, `2h`).
- **Catch real `.env.example` leaks before push** — detects accidental tokens (`ghp_...`, `github_pat_...`, `sk_live_...`, `AKIA...`, `sk-ant-...`, Slack tokens, JWTs, PEM keys) committed in template files.
- **Drift checks & generator** — verify `.env` parity against `.env.example`, or generate a clean `.env.example` from `env.contract.json`.
- **Secret-safe by default** — validation errors never echo secret values, and `createRedactor()` masks secrets in logs.
- **CI-native output** — outputs human text, JSON, or GitHub Actions annotations (`--format github`).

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

## GitHub Actions CI Integration

Guard `.env.example` on every pull request in 4 lines:

```yaml
- name: Audit .env.example for leaked secrets & syntax errors
  run: npx --yes dotenv-contract audit-example --example .env.example --format github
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

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) or open a [Bug Report](.github/ISSUE_TEMPLATE/bug_report.yml) / [Feature Request](.github/ISSUE_TEMPLATE/feature_request.yml).

## License

[MIT](LICENSE) © 2026 WALID1618Y
