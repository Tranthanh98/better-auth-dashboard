import { useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import type {
  CustomFieldDefinition,
  CustomFieldType,
} from "../lib/dashboard-api";
import { formatDateTime } from "../lib/format";
import { getErrorMessage } from "../lib/hooks";

export type CustomFieldDraft = Record<string, string | boolean>;

export interface FormFieldDefinition {
  name: string;
  type: CustomFieldType;
  options: string[] | null;
  isRequired: boolean;
  hasDefault?: boolean;
  isEditable?: boolean;
  label?: string;
  description?: string | null;
  isMultiline?: boolean;
}

/** Turns `companyName` or `first_name` into "Company name" or "First name". */
export function formatFieldLabel(name: string) {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/);
  if (words.length === 0 || !words[0]) return name;
  return words
    .map((word, index) => {
      if (word.length > 1 && word === word.toUpperCase()) return word;
      const lower = word.toLowerCase();
      return index === 0
        ? lower.charAt(0).toUpperCase() + lower.slice(1)
        : lower;
    })
    .join(" ");
}

function toDateTimeLocal(value: unknown) {
  if (typeof value !== "string" && !(value instanceof Date)) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function usesCheckbox(field: FormFieldDefinition, mode: "create" | "edit") {
  return (
    field.type === "boolean" &&
    field.isRequired &&
    (mode === "edit" || !field.hasDefault)
  );
}

export function createCustomFieldsDraft(
  fields: FormFieldDefinition[],
  values: Record<string, unknown>,
  mode: "create" | "edit"
): CustomFieldDraft {
  const draft: CustomFieldDraft = {};
  for (const field of fields) {
    const value = values[field.name];
    if (usesCheckbox(field, mode)) {
      draft[field.name] = Boolean(value);
    } else if (field.type === "boolean") {
      draft[field.name] =
        value === true ? "true" : value === false ? "false" : "";
    } else if (field.type === "date") {
      draft[field.name] = toDateTimeLocal(value);
    } else if (field.type === "string[]" || field.type === "number[]") {
      draft[field.name] = Array.isArray(value)
        ? value.map(String).join("\n")
        : "";
    } else if (field.type === "json") {
      draft[field.name] =
        value !== null && value !== undefined
          ? JSON.stringify(value, null, 2)
          : "";
    } else {
      draft[field.name] =
        value !== null && value !== undefined ? String(value) : "";
    }
  }
  return draft;
}

function parseFieldValue(
  field: FormFieldDefinition,
  raw: string | boolean,
  mode: "create" | "edit"
): { empty?: boolean; value?: unknown; error?: string } {
  const label = field.label || formatFieldLabel(field.name);
  const needsValue =
    mode === "create"
      ? field.isRequired && !field.hasDefault
      : field.isRequired;

  if (usesCheckbox(field, mode)) {
    return { value: Boolean(raw) };
  }
  const text = typeof raw === "string" ? raw : "";

  if (field.type === "string" || field.type === "select") {
    if (text === "") {
      return needsValue
        ? { error: `${label} is required` }
        : { empty: true, value: null };
    }
    return { value: text };
  }
  if (field.type === "boolean") {
    if (text === "") {
      return needsValue
        ? { error: `${label} is required` }
        : { empty: true, value: null };
    }
    return { value: text === "true" };
  }
  if (field.type === "number") {
    const trimmed = text.trim();
    if (trimmed === "") {
      return needsValue
        ? { error: `${label} is required` }
        : { empty: true, value: null };
    }
    const number = Number(trimmed);
    if (!Number.isFinite(number)) {
      return { error: `${label} must be a valid number` };
    }
    return { value: number };
  }
  if (field.type === "date") {
    const trimmed = text.trim();
    if (trimmed === "") {
      return needsValue
        ? { error: `${label} is required` }
        : { empty: true, value: null };
    }
    const date = new Date(trimmed);
    if (Number.isNaN(date.getTime())) {
      return { error: `${label} must be a valid date and time` };
    }
    return { value: date.toISOString() };
  }
  if (field.type === "string[]") {
    if (text.trim() === "") {
      return needsValue
        ? { error: `${label} is required` }
        : { empty: true, value: null };
    }
    const items = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    return { value: items };
  }
  if (field.type === "number[]") {
    if (text.trim() === "") {
      return needsValue
        ? { error: `${label} is required` }
        : { empty: true, value: null };
    }
    const numbers: number[] = [];
    for (const line of text
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean)) {
      const number = Number(line);
      if (!Number.isFinite(number)) {
        return { error: `${label} has an invalid number: "${line}"` };
      }
      numbers.push(number);
    }
    return { value: numbers };
  }
  if (field.type === "json") {
    if (text.trim() === "") {
      return needsValue
        ? { error: `${label} is required` }
        : { empty: true, value: null };
    }
    try {
      return { value: JSON.parse(text) };
    } catch {
      return { error: `${label} must be valid JSON` };
    }
  }
  return { empty: true, value: null };
}

export function parseCustomFieldsDraft(
  fields: CustomFieldDefinition[],
  draft: CustomFieldDraft,
  initialDraft: CustomFieldDraft,
  initialValues: Record<string, unknown>,
  mode: "create" | "edit"
) {
  const values: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  for (const field of fields) {
    if (!field.isEditable) continue;
    if (mode === "edit" && draft[field.name] === initialDraft[field.name]) {
      continue;
    }
    const parsed = parseFieldValue(field, draft[field.name] ?? "", mode);
    if (parsed.error) {
      errors[field.name] = parsed.error;
      continue;
    }
    if (mode === "create" && parsed.empty) continue;
    if (
      mode === "edit" &&
      JSON.stringify(parsed.value ?? null) ===
        JSON.stringify(initialValues[field.name] ?? null)
    ) {
      continue;
    }
    values[field.name] = parsed.value;
  }

  return { values, errors };
}

export function parseActionFieldsDraft(
  fields: FormFieldDefinition[],
  draft: CustomFieldDraft
) {
  const values: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  for (const field of fields) {
    const parsed = parseFieldValue(field, draft[field.name] ?? "", "edit");
    if (parsed.error) {
      errors[field.name] = parsed.error;
      continue;
    }
    values[field.name] = parsed.empty ? null : parsed.value;
  }

  return { values, errors };
}

function CustomFieldValue({
  field,
  value,
}: {
  field: CustomFieldDefinition;
  value: unknown;
}) {
  if (value === null || value === undefined) {
    return <span className="text-muted-foreground">Not set</span>;
  }
  if (field.type === "boolean") {
    return <>{value ? "Yes" : "No"}</>;
  }
  if (field.type === "date") {
    return <>{formatDateTime(String(value))}</>;
  }
  if (field.type === "string[]" || field.type === "number[]") {
    if (!Array.isArray(value) || value.length === 0) {
      return <span className="text-muted-foreground">Empty</span>;
    }
    return <>{value.join(", ")}</>;
  }
  if (field.type === "json" || typeof value === "object") {
    return (
      <pre className="bg-muted overflow-x-auto rounded-md p-2.5 font-mono text-[13px] whitespace-pre-wrap break-all">
        {JSON.stringify(value, null, 2)}
      </pre>
    );
  }
  return <span className="whitespace-pre-wrap">{String(value)}</span>;
}

/** One-line plain-text summary of set values, for compact rows such as members. */
export function summarizeCustomFields(
  fields: CustomFieldDefinition[],
  values: Record<string, unknown> | undefined
) {
  if (!values) return "";
  const parts: string[] = [];
  for (const field of fields) {
    const value = values[field.name];
    if (value === null || value === undefined) continue;
    const label = formatFieldLabel(field.name);
    let text: string;
    if (field.type === "boolean") text = value ? "Yes" : "No";
    else if (field.type === "date") text = formatDateTime(String(value));
    else if (Array.isArray(value)) text = value.join(", ");
    else if (typeof value === "object") text = JSON.stringify(value);
    else text = String(value);
    parts.push(`${label}: ${text}`);
  }
  return parts.join(" · ");
}

/** Shows custom field names and values as plain text (links are never clickable). */
export function CustomFieldsList({
  fields,
  values,
}: {
  fields: CustomFieldDefinition[];
  values: Record<string, unknown>;
}) {
  return (
    <dl className="divide-y">
      {fields.map((field) => (
        <div
          key={field.name}
          className="grid gap-x-4 px-4 py-2.5 sm:grid-cols-[10rem_1fr]"
        >
          <dt className="text-muted-foreground min-w-0 break-words">
            {formatFieldLabel(field.name)}
          </dt>
          <dd className="min-w-0 wrap-anywhere">
            <CustomFieldValue field={field} value={values[field.name]} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Inputs for editable custom fields and custom actions. */
export function CustomFieldsInputs({
  fields,
  draft,
  errors,
  mode,
  disabled = false,
  onChange,
}: {
  fields: FormFieldDefinition[];
  draft: CustomFieldDraft;
  errors: Record<string, string>;
  mode: "create" | "edit";
  disabled?: boolean;
  onChange: (name: string, value: string | boolean) => void;
}) {
  return (
    <>
      {fields
        .filter((field) => field.isEditable !== false)
        .map((field) => {
          const label = field.label || formatFieldLabel(field.name);
          const error = errors[field.name];
          const isRequired =
            mode === "create"
              ? field.isRequired && !field.hasDefault
              : field.isRequired;

          if (usesCheckbox(field, mode)) {
            return (
              <div key={field.name} className="grid gap-1">
                <label className="flex items-center gap-2 font-medium break-words">
                  <input
                    type="checkbox"
                    checked={Boolean(draft[field.name])}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange(field.name, event.target.checked)
                    }
                    className="accent-brand size-4 shrink-0"
                  />
                  <span className="min-w-0 break-words">{label}</span>
                </label>
                {field.description && !error && (
                  <p className="text-muted-foreground text-[13px] break-words">
                    {field.description}
                  </p>
                )}
                {error && (
                  <p className="text-destructive break-words">{error}</p>
                )}
              </div>
            );
          }

          const value =
            typeof draft[field.name] === "string"
              ? (draft[field.name] as string)
              : "";
          const hintParts: string[] = [];
          if (field.description) hintParts.push(field.description);
          else if (isRequired) hintParts.push("Required");
          else if (mode === "create" && field.hasDefault)
            hintParts.push("Uses default if left empty");
          if (field.type === "string[]") hintParts.push("One item per line");
          else if (field.type === "number[]")
            hintParts.push("One number per line");
          else if (field.type === "json") hintParts.push("JSON");
          const hint = hintParts.join(" · ") || undefined;

          return (
            <Field
              key={field.name}
              label={label}
              hint={hint}
              error={error}
              required={isRequired}
            >
              {(control) => {
                if (field.type === "boolean") {
                  return (
                    <Select
                      {...control}
                      disabled={disabled}
                      value={value}
                      onChange={(event) =>
                        onChange(field.name, event.target.value)
                      }
                    >
                      <option value="">Not set</option>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </Select>
                  );
                }
                if (field.type === "select") {
                  return (
                    <Select
                      {...control}
                      disabled={disabled}
                      value={value}
                      onChange={(event) =>
                        onChange(field.name, event.target.value)
                      }
                    >
                      <option value="">
                        {isRequired ? "Choose…" : "Not set"}
                      </option>
                      {field.options?.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </Select>
                  );
                }
                if (field.type === "number") {
                  return (
                    <Input
                      {...control}
                      type="number"
                      step="any"
                      disabled={disabled}
                      value={value}
                      onChange={(event) =>
                        onChange(field.name, event.target.value)
                      }
                    />
                  );
                }
                if (field.type === "date") {
                  return (
                    <Input
                      {...control}
                      type="datetime-local"
                      disabled={disabled}
                      value={value}
                      onChange={(event) =>
                        onChange(field.name, event.target.value)
                      }
                    />
                  );
                }
                if (
                  field.isMultiline ||
                  field.type === "string[]" ||
                  field.type === "number[]" ||
                  field.type === "json"
                ) {
                  return (
                    <Textarea
                      {...control}
                      disabled={disabled}
                      value={value}
                      onChange={(event) =>
                        onChange(field.name, event.target.value)
                      }
                      className={
                        field.type === "json"
                          ? "font-mono text-[13px]"
                          : undefined
                      }
                    />
                  );
                }
                return (
                  <Input
                    {...control}
                    type="text"
                    disabled={disabled}
                    value={value}
                    onChange={(event) =>
                      onChange(field.name, event.target.value)
                    }
                  />
                );
              }}
            </Field>
          );
        })}
    </>
  );
}

/** Dialog that edits a record's editable custom fields and optionally shows read-only ones. */
export function CustomFieldsDialog({
  title,
  fields,
  values,
  showReadOnly = false,
  onSave,
  onClose,
}: {
  title: string;
  fields: CustomFieldDefinition[];
  values: Record<string, unknown>;
  showReadOnly?: boolean;
  onSave: (changed: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}) {
  const editable = fields.filter((field) => field.isEditable);
  const readOnly = fields.filter((field) => !field.isEditable);
  const [initialDraft] = useState(() =>
    createCustomFieldsDraft(editable, values, "edit")
  );
  const [draft, setDraft] = useState<CustomFieldDraft>(initialDraft);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseCustomFieldsDraft(
      editable,
      draft,
      initialDraft,
      values,
      "edit"
    );
    if (Object.keys(parsed.errors).length > 0) {
      setFieldErrors(parsed.errors);
      setError(Object.values(parsed.errors)[0]);
      return;
    }
    if (Object.keys(parsed.values).length === 0) {
      onClose();
      return;
    }
    setIsBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await onSave(parsed.values);
    } catch (err) {
      setError(getErrorMessage(err));
      setIsBusy(false);
    }
  };

  return (
    <Dialog title={title} onClose={() => !isBusy && onClose()}>
      <form onSubmit={handleSubmit} className="grid gap-4">
        <CustomFieldsInputs
          fields={editable}
          draft={draft}
          errors={fieldErrors}
          mode="edit"
          onChange={(name, value) => {
            setDraft((current) => ({ ...current, [name]: value }));
            if (fieldErrors[name]) {
              setFieldErrors((current) => {
                const next = { ...current };
                delete next[name];
                return next;
              });
            }
          }}
        />
        {showReadOnly && readOnly.length > 0 && (
          <div className="rounded-md border">
            <p className="bg-muted text-muted-foreground border-b px-4 py-1.5 text-[13px] font-medium">
              Read-only fields
            </p>
            <CustomFieldsList fields={readOnly} values={values} />
          </div>
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isBusy}>
            Cancel
          </Button>
          <Button type="submit" disabled={isBusy}>
            Save
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/** Panel showing custom fields, with an Edit button and dialog when editable. */
export function CustomFieldsPanel({
  fields,
  values,
  canEdit,
  isDisabled = false,
  onSave,
}: {
  fields: CustomFieldDefinition[];
  values: Record<string, unknown>;
  canEdit: boolean;
  isDisabled?: boolean;
  onSave: (changed: Record<string, unknown>) => Promise<void>;
}) {
  const [isEditing, setIsEditing] = useState(false);
  if (fields.length === 0) return null;
  const hasEditable = fields.some((field) => field.isEditable);

  return (
    <>
      <Panel
        title="Custom fields"
        aside={
          canEdit && hasEditable ? (
            <Button
              variant="outline"
              size="sm"
              className="text-foreground"
              disabled={isDisabled}
              onClick={() => setIsEditing(true)}
            >
              Edit
            </Button>
          ) : undefined
        }
      >
        <CustomFieldsList fields={fields} values={values} />
      </Panel>
      {isEditing && (
        <CustomFieldsDialog
          title="Edit custom fields"
          fields={fields}
          values={values}
          onClose={() => setIsEditing(false)}
          onSave={async (changed) => {
            await onSave(changed);
            setIsEditing(false);
          }}
        />
      )}
    </>
  );
}
