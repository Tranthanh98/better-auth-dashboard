import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  createCustomFieldsDraft,
  CustomFieldsInputs,
  parseCustomFieldsDraft,
  type CustomFieldDraft,
} from "@/components/custom-fields";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { organizationApi } from "../lib/auth-client";
import type { CustomFieldDefinition } from "../lib/dashboard-api";
import { getErrorMessage, useDebounced, useQuery } from "../lib/hooks";

export interface OrganizationValues {
  name: string;
  slug: string;
  logo: string;
  customFields?: Record<string, unknown>;
}

function toSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function validateLogoUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\/(?![/\\])/.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol === "http:" || url.protocol === "https:") return null;
  } catch {
    // Fall through to validation error.
  }
  return "Enter an http(s) URL or a path starting with /";
}

/** Creates or edits an organization. New ones get a slug from their name. */
export function OrganizationForm({
  initial,
  customFields = [],
  submitLabel,
  cancelTo,
  onSubmit,
}: {
  initial?: OrganizationValues;
  customFields?: CustomFieldDefinition[];
  submitLabel: string;
  cancelTo: string;
  onSubmit: (values: OrganizationValues) => Promise<void>;
}) {
  const editableFields = customFields.filter((field) => field.isEditable);
  const [form, setForm] = useState(initial ?? { name: "", slug: "", logo: "" });
  const [initialDraft] = useState<CustomFieldDraft>(() =>
    createCustomFieldsDraft(editableFields, {}, "create")
  );
  const [customDraft, setCustomDraft] =
    useState<CustomFieldDraft>(initialDraft);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The app may use other slug formats, so an unchanged slug is kept as it is.
  const currentSlug =
    form.slug === initial?.slug ? form.slug : toSlug(form.slug);
  const slug = useDebounced(currentSlug, 400);
  const check = useQuery(slug, async () => {
    if (slug.length < 2 || slug === initial?.slug)
      return { slug, isTaken: false };
    // After any other error, the server decides when the form is submitted.
    const { error } = await organizationApi.checkSlug({ slug });
    return { slug, isTaken: error?.code === "ORGANIZATION_SLUG_ALREADY_TAKEN" };
  });
  const isTaken = check.data?.slug === currentSlug && check.data.isTaken;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const values: OrganizationValues = {
      ...form,
      slug: currentSlug,
      logo: form.logo.trim(),
    };
    if (values.slug !== initial?.slug && values.slug.length < 2) {
      setError("The slug needs at least 2 characters");
      return;
    }
    const nextLogoError = validateLogoUrl(values.logo);
    if (nextLogoError) {
      setLogoError(nextLogoError);
      setError(nextLogoError);
      return;
    }
    if (editableFields.length > 0) {
      const parsed = parseCustomFieldsDraft(
        editableFields,
        customDraft,
        initialDraft,
        {},
        "create"
      );
      if (Object.keys(parsed.errors).length > 0) {
        setFieldErrors(parsed.errors);
        setError(Object.values(parsed.errors)[0]);
        return;
      }
      values.customFields = parsed.values;
    }
    setIsSubmitting(true);
    setError(null);
    setLogoError(null);
    setFieldErrors({});
    try {
      await onSubmit(values);
    } catch (err) {
      setError(getErrorMessage(err));
      setIsSubmitting(false);
    }
  };

  return (
    <>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <Card>
        <form onSubmit={handleSubmit} className="grid gap-4 p-5">
          <Field label="Name">
            {(control) => (
              <Input
                {...control}
                value={form.name}
                onChange={(event) => {
                  const name = event.target.value;
                  setForm({
                    ...form,
                    name,
                    ...(initial ? {} : { slug: toSlug(name) }),
                  });
                }}
                required
              />
            )}
          </Field>
          <Field
            label="Slug"
            hint="Used in URLs. Lowercase letters, numbers and hyphens."
            error={isTaken ? "This slug is already taken" : null}
          >
            {(control) => (
              <Input
                {...control}
                value={form.slug}
                onChange={(event) =>
                  setForm({ ...form, slug: event.target.value.toLowerCase() })
                }
                className="font-mono text-[13px]"
                required
              />
            )}
          </Field>
          <Field
            label="Logo URL"
            hint="Optional. Enter an http(s) URL or a path starting with /."
            error={logoError}
          >
            {(control) => (
              <Input
                {...control}
                // Not type="url": apps can also store a path like /logo.png.
                inputMode="url"
                value={form.logo}
                onChange={(event) => {
                  setForm({ ...form, logo: event.target.value });
                  if (logoError) setLogoError(null);
                }}
              />
            )}
          </Field>
          {editableFields.length > 0 && (
            <CustomFieldsInputs
              fields={editableFields}
              draft={customDraft}
              errors={fieldErrors}
              mode="create"
              onChange={(name, value) => {
                setCustomDraft((current) => ({ ...current, [name]: value }));
                if (fieldErrors[name]) {
                  setFieldErrors((current) => {
                    const next = { ...current };
                    delete next[name];
                    return next;
                  });
                }
              }}
            />
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" asChild>
              <Link to={cancelTo}>Cancel</Link>
            </Button>
            <Button type="submit" disabled={isSubmitting || isTaken}>
              {submitLabel}
            </Button>
          </div>
        </form>
      </Card>
    </>
  );
}
