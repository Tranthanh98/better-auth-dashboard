import { badRequest } from "./organization-store.js";

export type FieldType =
  | "string"
  | "number"
  | "boolean"
  | "date"
  | "json"
  | "string[]"
  | "number[]"
  | "select"
  | "unknown";

export interface FieldInputValidator {
  readonly "~standard": {
    readonly validate: (
      value: unknown
    ) =>
      | { readonly value: unknown; readonly issues?: undefined }
      | { readonly issues: ReadonlyArray<{ readonly message?: string }> }
      | Promise<
          | { readonly value: unknown; readonly issues?: undefined }
          | { readonly issues: ReadonlyArray<{ readonly message?: string }> }
        >;
  };
}

export interface ValidatableField {
  type: unknown;
  required?: boolean;
  validator?: {
    input?: FieldInputValidator;
  };
}

const KNOWN_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "date",
  "json",
  "string[]",
  "number[]",
]);

const ISO_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export function getFieldType(type: unknown): {
  type: FieldType;
  options: string[] | null;
} {
  if (
    Array.isArray(type) &&
    type.length > 0 &&
    type.every((item) => typeof item === "string")
  ) {
    return { type: "select", options: [...type] };
  }
  if (typeof type === "string" && KNOWN_TYPES.has(type)) {
    return { type: type as FieldType, options: null };
  }
  return { type: "unknown", options: null };
}

export function parseDateValue(value: unknown) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value !== "string" || !ISO_DATE_PATTERN.test(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // Reject rolled-over dates like 2026-02-30 when no timezone offset shifts the day.
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T.*Z$)/);
  if (match) {
    const [, year, month, day] = match;
    if (
      date.getUTCFullYear() !== Number(year) ||
      date.getUTCMonth() + 1 !== Number(month) ||
      date.getUTCDate() !== Number(day)
    ) {
      return null;
    }
  }
  return date;
}

function isJsonValue(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    return Object.values(value).every(isJsonValue);
  }
  return false;
}

export function checkFieldType(
  name: string,
  fieldType: unknown,
  value: unknown
): unknown {
  const { type, options } = getFieldType(fieldType);
  switch (type) {
    case "string":
      if (typeof value !== "string") {
        throw badRequest("FIELD_INVALID", `Field "${name}" must be text`);
      }
      return value;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw badRequest("FIELD_INVALID", `Field "${name}" must be a number`);
      }
      return value;
    case "boolean":
      if (typeof value !== "boolean") {
        throw badRequest(
          "FIELD_INVALID",
          `Field "${name}" must be true or false`
        );
      }
      return value;
    case "date": {
      const date = parseDateValue(value);
      if (!date) {
        throw badRequest(
          "FIELD_INVALID",
          `Field "${name}" must be a valid date`
        );
      }
      return date;
    }
    case "select":
      if (typeof value !== "string" || !options?.includes(value)) {
        throw badRequest(
          "FIELD_INVALID",
          `Field "${name}" must be one of: ${options?.join(", ")}`
        );
      }
      return value;
    case "string[]":
      if (
        !Array.isArray(value) ||
        value.some((item) => typeof item !== "string")
      ) {
        throw badRequest(
          "FIELD_INVALID",
          `Field "${name}" must be a list of text values`
        );
      }
      return value;
    case "number[]":
      if (
        !Array.isArray(value) ||
        value.some((item) => typeof item !== "number" || !Number.isFinite(item))
      ) {
        throw badRequest(
          "FIELD_INVALID",
          `Field "${name}" must be a list of numbers`
        );
      }
      return value;
    case "json":
      if (!isJsonValue(value)) {
        throw badRequest("FIELD_INVALID", `Field "${name}" must be valid JSON`);
      }
      return value;
    default:
      throw badRequest(
        "FIELD_NOT_EDITABLE",
        `Field "${name}" cannot be edited`
      );
  }
}

export async function validateFieldValue(
  name: string,
  field: ValidatableField,
  rawValue: unknown
): Promise<unknown> {
  const isRequired = field.required !== false;
  if (rawValue === null || rawValue === undefined) {
    if (isRequired) {
      throw badRequest("FIELD_REQUIRED", `Field "${name}" is required`);
    }
    return null;
  }
  let value = checkFieldType(name, field.type, rawValue);
  if (field.validator?.input) {
    const result = await field.validator.input["~standard"].validate(value);
    if ("issues" in result && result.issues) {
      const message = result.issues[0]?.message;
      throw badRequest(
        "FIELD_INVALID",
        message || `Invalid value for "${name}"`
      );
    }
    value = result.value;
  }
  return value;
}
