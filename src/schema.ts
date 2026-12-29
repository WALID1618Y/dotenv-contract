export type FieldKind =
  | "string"
  | "number"
  | "integer"
  | "port"
  | "boolean"
  | "url"
  | "email"
  | "json"
  | "enum"
  | "duration";

export interface CommonFieldOptions<T> {
  readonly optional?: boolean;
  readonly default?: T;
  readonly secret?: boolean;
  readonly description?: string;
  readonly example?: string;
}

export interface StringFieldOptions extends CommonFieldOptions<string> {
  readonly nonEmpty?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: RegExp | string;
}

export interface NumberFieldOptions extends CommonFieldOptions<number> {
  readonly min?: number;
  readonly max?: number;
}

export interface UrlFieldOptions extends CommonFieldOptions<string> {
  readonly protocols?: ReadonlyArray<string>;
}

export interface JsonFieldOptions<T> extends CommonFieldOptions<T> {}

export interface EnvFieldSpec<T = unknown, Required extends boolean = true> {
  readonly kind: FieldKind;
  readonly optional: boolean;
  readonly hasDefault: boolean;
  readonly defaultValue: T | undefined;
  readonly secret: boolean;
  readonly description?: string;
  readonly example?: string;
  readonly nonEmpty?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: RegExp;
  readonly min?: number;
  readonly max?: number;
  readonly protocols?: ReadonlyArray<string>;
  readonly values?: ReadonlyArray<string>;
  readonly _type?: (value: Required extends true ? T : T | undefined) => void;
}

export type AnyEnvFieldSpec = EnvFieldSpec<any, any>;

export type EnvContractShape = Record<string, AnyEnvFieldSpec>;

export type InferField<F> = F extends EnvFieldSpec<infer T, infer Required>
  ? Required extends true
    ? T
    : T | undefined
  : never;

export type InferContract<S extends EnvContractShape> = {
  readonly [K in keyof S]: InferField<S[K]>;
};

export interface EnvContract<S extends EnvContractShape = EnvContractShape> {
  readonly schema: S;
}

export interface ValidationIssue {
  readonly key: string;
  readonly code:
    | "MISSING_REQUIRED"
    | "INVALID_VALUE"
    | "EXTRA_KEY";
  readonly message: string;
  readonly secret: boolean;
  readonly line?: number;
}

export interface ValidationSuccess<S extends EnvContractShape> {
  readonly ok: true;
  readonly values: InferContract<S>;
  readonly issues: ReadonlyArray<ValidationIssue>;
  readonly secretValues: ReadonlyArray<string>;
}

export interface ValidationFailure {
  readonly ok: false;
  readonly values?: undefined;
  readonly issues: ReadonlyArray<ValidationIssue>;
  readonly secretValues: ReadonlyArray<string>;
}

export type ValidationResult<S extends EnvContractShape> =
  | ValidationSuccess<S>
  | ValidationFailure;

export interface ValidateOptions {
  readonly linesByKey?: Readonly<Record<string, number>>;
  readonly allowExtra?: boolean;
}

type OptionalFlag<O extends CommonFieldOptions<any> | undefined> =
  O extends { readonly optional: true }
    ? O extends { readonly default: infer _D }
      ? true
      : false
    : true;

function makeSpec<T, R extends boolean>(
  kind: FieldKind,
  opts: CommonFieldOptions<T> | undefined,
  extra: Partial<Omit<EnvFieldSpec<T, R>, "kind" | "optional" | "hasDefault" | "defaultValue" | "secret">> = {},
): EnvFieldSpec<T, R> {
  const hasDefault = opts !== undefined && Object.hasOwn(opts, "default") && opts.default !== undefined;
  const spec: EnvFieldSpec<T, R> = {
    kind,
    optional: opts?.optional ?? false,
    hasDefault,
    defaultValue: opts?.default,
    secret: opts?.secret ?? false,
    ...(opts?.description !== undefined ? { description: opts.description } : {}),
    ...(opts?.example !== undefined ? { example: opts.example } : {}),
    ...extra,
  };
  return spec;
}

function compilePattern(pattern: RegExp | string | undefined): RegExp | undefined {
  if (pattern === undefined) {
    return undefined;
  }
  return typeof pattern === "string" ? new RegExp(pattern) : pattern;
}

/**
 * Schema builders for declaring environment contracts with static TypeScript inference.
 */
export const env = {
  string<O extends StringFieldOptions | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<string, OptionalFlag<O>> {
    const compiled = compilePattern(opts?.pattern);
    return makeSpec<string, OptionalFlag<O>>("string", opts, {
      ...(opts?.nonEmpty !== undefined ? { nonEmpty: opts.nonEmpty } : {}),
      ...(opts?.minLength !== undefined ? { minLength: opts.minLength } : {}),
      ...(opts?.maxLength !== undefined ? { maxLength: opts.maxLength } : {}),
      ...(compiled !== undefined ? { pattern: compiled } : {}),
    });
  },

  number<O extends NumberFieldOptions | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<number, OptionalFlag<O>> {
    return makeSpec<number, OptionalFlag<O>>("number", opts, {
      ...(opts?.min !== undefined ? { min: opts.min } : {}),
      ...(opts?.max !== undefined ? { max: opts.max } : {}),
    });
  },

  integer<O extends NumberFieldOptions | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<number, OptionalFlag<O>> {
    return makeSpec<number, OptionalFlag<O>>("integer", opts, {
      ...(opts?.min !== undefined ? { min: opts.min } : {}),
      ...(opts?.max !== undefined ? { max: opts.max } : {}),
    });
  },

  port<O extends CommonFieldOptions<number> | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<number, OptionalFlag<O>> {
    return makeSpec<number, OptionalFlag<O>>("port", opts, { min: 1, max: 65535 });
  },

  boolean<O extends CommonFieldOptions<boolean> | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<boolean, OptionalFlag<O>> {
    return makeSpec<boolean, OptionalFlag<O>>("boolean", opts);
  },

  url<O extends UrlFieldOptions | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<string, OptionalFlag<O>> {
    return makeSpec<string, OptionalFlag<O>>("url", opts, {
      ...(opts?.protocols !== undefined ? { protocols: opts.protocols } : {}),
    });
  },

  email<O extends CommonFieldOptions<string> | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<string, OptionalFlag<O>> {
    return makeSpec<string, OptionalFlag<O>>("email", opts);
  },

  json<T = unknown, O extends JsonFieldOptions<T> | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<T, OptionalFlag<O>> {
    return makeSpec<T, OptionalFlag<O>>("json", opts);
  },

  enum<const Values extends ReadonlyArray<string>, O extends CommonFieldOptions<Values[number]> | undefined = undefined>(
    values: Values,
    opts?: O,
  ): EnvFieldSpec<Values[number], OptionalFlag<O>> {
    if (values.length === 0) {
      throw new Error("env.enum() requires at least one allowed value.");
    }
    return makeSpec<Values[number], OptionalFlag<O>>("enum", opts, { values });
  },

  duration<O extends CommonFieldOptions<number> | undefined = undefined>(
    opts?: O,
  ): EnvFieldSpec<number, OptionalFlag<O>> {
    return makeSpec<number, OptionalFlag<O>>("duration", opts);
  },
};

/**
 * Defines a typed environment contract.
 */
export function defineContract<S extends EnvContractShape>(schema: S): EnvContract<S> {
  return { schema };
}

/**
 * Parses a human-friendly duration literal (`500ms`, `30s`, `5m`, `2h`, `1d`) into milliseconds.
 * Returns `undefined` when invalid.
 */
export function parseDurationMs(raw: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)$/i.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0) {
    return undefined;
  }
  const unit = match[2]!.toLowerCase();
  const multiplier =
    unit === "ms"
      ? 1
      : unit === "s"
        ? 1000
        : unit === "m"
          ? 60_000
          : unit === "h"
            ? 3_600_000
            : 86_400_000;
  return Math.round(amount * multiplier);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseFieldValue(
  key: string,
  raw: string,
  spec: AnyEnvFieldSpec,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly reason: string } {
  switch (spec.kind) {
    case "string": {
      if ((spec.nonEmpty ?? false) && raw.trim().length === 0) {
        return { ok: false, reason: `${key} must not be empty.` };
      }
      if (spec.minLength !== undefined && raw.length < spec.minLength) {
        return { ok: false, reason: `${key} must have at least ${spec.minLength} characters.` };
      }
      if (spec.maxLength !== undefined && raw.length > spec.maxLength) {
        return { ok: false, reason: `${key} must have at most ${spec.maxLength} characters.` };
      }
      if (spec.pattern !== undefined && !spec.pattern.test(raw)) {
        return { ok: false, reason: `${key} does not match pattern ${spec.pattern}.` };
      }
      return { ok: true, value: raw };
    }

    case "number":
    case "integer":
    case "port": {
      if (raw.trim().length === 0) {
        return { ok: false, reason: `${key} must be a valid ${spec.kind}.` };
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) {
        return { ok: false, reason: `${key} must be a finite number.` };
      }
      if ((spec.kind === "integer" || spec.kind === "port") && !Number.isInteger(parsed)) {
        return { ok: false, reason: `${key} must be an integer.` };
      }
      const min = spec.min;
      const max = spec.max;
      if (min !== undefined && parsed < min) {
        return { ok: false, reason: `${key} must be >= ${min}.` };
      }
      if (max !== undefined && parsed > max) {
        return { ok: false, reason: `${key} must be <= ${max}.` };
      }
      return { ok: true, value: parsed };
    }

    case "boolean": {
      const normalized = raw.trim().toLowerCase();
      if (normalized === "true" || normalized === "1" || normalized === "yes") {
        return { ok: true, value: true };
      }
      if (normalized === "false" || normalized === "0" || normalized === "no") {
        return { ok: true, value: false };
      }
      return {
        ok: false,
        reason: `${key} must be a boolean (true/false, 1/0, yes/no).`,
      };
    }

    case "url": {
      let parsed: URL;
      try {
        parsed = new URL(raw);
      } catch {
        return { ok: false, reason: `${key} must be a valid URL.` };
      }
      if (spec.protocols !== undefined && spec.protocols.length > 0) {
        const normalizedProtocols = spec.protocols.map((p) => (p.endsWith(":") ? p.toLowerCase() : `${p.toLowerCase()}:`));
        if (!normalizedProtocols.includes(parsed.protocol.toLowerCase())) {
          return {
            ok: false,
            reason: `${key} URL protocol "${parsed.protocol}" is not in allowed protocols [${normalizedProtocols.join(", ")}].`,
          };
        }
      }
      return { ok: true, value: raw };
    }

    case "email": {
      if (!EMAIL_PATTERN.test(raw.trim())) {
        return { ok: false, reason: `${key} must be a valid email address.` };
      }
      return { ok: true, value: raw.trim() };
    }

    case "json": {
      try {
        return { ok: true, value: JSON.parse(raw) };
      } catch {
        return { ok: false, reason: `${key} must be valid JSON.` };
      }
    }

    case "enum": {
      const allowed = spec.values ?? [];
      if (!allowed.includes(raw)) {
        return {
          ok: false,
          reason: `${key} must be one of [${allowed.join(", ")}].`,
        };
      }
      return { ok: true, value: raw };
    }

    case "duration": {
      const ms = parseDurationMs(raw);
      if (ms === undefined) {
        return {
          ok: false,
          reason: `${key} must be a duration such as 500ms, 30s, 5m, 2h, or 1d.`,
        };
      }
      return { ok: true, value: ms };
    }
  }
}

/**
 * Validates a key-value map (such as `process.env` or `parseDotenv(...).values`) against a contract.
 * Never embeds secret values inside validation error messages.
 */
export function validateEnv<S extends EnvContractShape>(
  contract: EnvContract<S>,
  source: Readonly<Record<string, string | undefined>>,
  options: ValidateOptions = {},
): ValidationResult<S> {
  const output: Record<string, unknown> = {};
  const issues: ValidationIssue[] = [];
  const secretValues: string[] = [];
  const allowExtra = options.allowExtra ?? true;
  const linesByKey = options.linesByKey ?? {};

  for (const [key, spec] of Object.entries(contract.schema)) {
    const raw = Object.hasOwn(source, key) ? source[key] : undefined;
    const line = Object.hasOwn(linesByKey, key) ? linesByKey[key] : undefined;

    if (raw === undefined) {
      if (spec.hasDefault) {
        output[key] = spec.defaultValue;
        continue;
      }
      if (spec.optional) {
        output[key] = undefined;
        continue;
      }
      issues.push({
        key,
        code: "MISSING_REQUIRED",
        message: `Missing required environment variable ${key}.`,
        secret: spec.secret,
        ...(line !== undefined ? { line } : {}),
      });
      continue;
    }

    if (spec.secret && raw.length > 0) {
      secretValues.push(raw);
    }

    const parsed = parseFieldValue(key, raw, spec);
    if (!parsed.ok) {
      issues.push({
        key,
        code: "INVALID_VALUE",
        message: parsed.reason,
        secret: spec.secret,
        ...(line !== undefined ? { line } : {}),
      });
      continue;
    }

    output[key] = parsed.value;
  }

  if (!allowExtra) {
    for (const key of Object.keys(source)) {
      if (!Object.hasOwn(contract.schema, key) && source[key] !== undefined) {
        const line = Object.hasOwn(linesByKey, key) ? linesByKey[key] : undefined;
        issues.push({
          key,
          code: "EXTRA_KEY",
          message: `Unexpected environment variable ${key} not declared in contract.`,
          secret: false,
          ...(line !== undefined ? { line } : {}),
        });
      }
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      issues,
      secretValues,
    };
  }

  return {
    ok: true,
    values: output as InferContract<S>,
    issues: [],
    secretValues,
  };
}

/**
 * Throws a formatted error listing all validation issues without exposing secret values.
 */
export function assertValidEnv<S extends EnvContractShape>(
  contract: EnvContract<S>,
  source: Readonly<Record<string, string | undefined>>,
  options: ValidateOptions = {},
): InferContract<S> {
  const result = validateEnv(contract, source, options);
  if (result.ok) {
    return result.values;
  }
  const summary = result.issues.map((issue) => `- ${issue.message}`).join("\n");
  throw new Error(`Environment contract validation failed:\n${summary}`);
}

export interface JsonContractEntry {
  readonly type: FieldKind;
  readonly optional?: boolean;
  readonly default?: unknown;
  readonly secret?: boolean;
  readonly description?: string;
  readonly example?: string;
  readonly nonEmpty?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly min?: number;
  readonly max?: number;
  readonly protocols?: ReadonlyArray<string>;
  readonly values?: ReadonlyArray<string>;
}

const SUPPORTED_KINDS = new Set<FieldKind>([
  "string",
  "number",
  "integer",
  "port",
  "boolean",
  "url",
  "email",
  "json",
  "enum",
  "duration",
]);

/**
 * Converts a plain JSON contract object (such as `env.contract.json`) into an {@link EnvContract}.
 */
export function parseContractJson(input: unknown): EnvContract {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("JSON contract root must be an object mapping variable names to field rules.");
  }

  const schema: EnvContractShape = {};
  for (const [key, rawRule] of Object.entries(input)) {
    if (typeof rawRule !== "object" || rawRule === null || Array.isArray(rawRule)) {
      throw new Error(`Contract rule for "${key}" must be an object.`);
    }
    const rule = rawRule as JsonContractEntry;
    if (!SUPPORTED_KINDS.has(rule.type)) {
      throw new Error(`Contract rule for "${key}" has unsupported type "${String(rule.type)}".`);
    }
    if (rule.type === "enum" && (!Array.isArray(rule.values) || rule.values.length === 0)) {
      throw new Error(`Enum contract rule for "${key}" must include a non-empty "values" array.`);
    }

    const common: CommonFieldOptions<any> = {
      ...(rule.optional !== undefined ? { optional: rule.optional } : {}),
      ...(Object.hasOwn(rule, "default") ? { default: rule.default } : {}),
      ...(rule.secret !== undefined ? { secret: rule.secret } : {}),
      ...(rule.description !== undefined ? { description: rule.description } : {}),
      ...(rule.example !== undefined ? { example: rule.example } : {}),
    };

    switch (rule.type) {
      case "string":
        schema[key] = env.string({
          ...common,
          ...(rule.nonEmpty !== undefined ? { nonEmpty: rule.nonEmpty } : {}),
          ...(rule.minLength !== undefined ? { minLength: rule.minLength } : {}),
          ...(rule.maxLength !== undefined ? { maxLength: rule.maxLength } : {}),
          ...(rule.pattern !== undefined ? { pattern: rule.pattern } : {}),
        });
        break;
      case "number":
        schema[key] = env.number({
          ...common,
          ...(rule.min !== undefined ? { min: rule.min } : {}),
          ...(rule.max !== undefined ? { max: rule.max } : {}),
        });
        break;
      case "integer":
        schema[key] = env.integer({
          ...common,
          ...(rule.min !== undefined ? { min: rule.min } : {}),
          ...(rule.max !== undefined ? { max: rule.max } : {}),
        });
        break;
      case "port":
        schema[key] = env.port(common);
        break;
      case "boolean":
        schema[key] = env.boolean(common);
        break;
      case "url":
        schema[key] = env.url({
          ...common,
          ...(rule.protocols !== undefined ? { protocols: rule.protocols } : {}),
        });
        break;
      case "email":
        schema[key] = env.email(common);
        break;
      case "json":
        schema[key] = env.json(common);
        break;
      case "enum":
        schema[key] = env.enum(rule.values!, common);
        break;
      case "duration":
        schema[key] = env.duration(common);
        break;
    }
  }

  return defineContract(schema);
}
