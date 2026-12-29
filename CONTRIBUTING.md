# Contributing to dotenv-contract

Contributions, bug reports, and feature requests are welcome!

## Development Setup

Requirements: **Node.js >= 20** and **npm**.

```bash
npm install
npm run typecheck
npm test
```

## Guidelines

- Keep `dotenv-contract` **zero-dependency** at runtime (`"dependencies"` should stay empty).
- Never include secret values in thrown errors or validation output.
- Include unit tests under `test/` using `node:test` and `node:assert/strict` for every bug fix or new feature.
- Ensure `npm run typecheck` and `npm test` pass before opening a pull request.
