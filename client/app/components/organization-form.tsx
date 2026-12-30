import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { organizationApi } from "../lib/auth-client";
import { getErrorMessage, useDebounced, useQuery } from "../lib/hooks";

export interface OrganizationValues {
  name: string;
  slug: string;
  logo: string;
}

function toSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Creates or edits an organization. New ones get a slug from their name. */
export function OrganizationForm({
  initial,
  submitLabel,
  cancelTo,
  onSubmit,
}: {
  initial?: OrganizationValues;
  submitLabel: string;
  cancelTo: string;
  onSubmit: (values: OrganizationValues) => Promise<void>;
}) {
  const [form, setForm] = useState(initial ?? { name: "", slug: "", logo: "" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slug = useDebounced(toSlug(form.slug), 400);
  const check = useQuery(slug, async () => {
    if (slug.length < 2 || slug === initial?.slug) return { slug, isTaken: false };
    // The server answers with an error when the slug is taken.
    const { data } = await organizationApi.checkSlug({ slug });
    return { slug, isTaken: data?.status !== true };
  });
  const isTaken =
    check.data?.slug === toSlug(form.slug) && check.data.isTaken;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const values = { ...form, slug: toSlug(form.slug) };
    if (values.slug.length < 2) {
      setError("The slug needs at least 2 characters");
      return;
    }
    setIsSubmitting(true);
    setError(null);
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
          <Field label="Logo URL" hint="Optional">
            {(control) => (
              <Input
                {...control}
                type="url"
                value={form.logo}
                onChange={(event) => setForm({ ...form, logo: event.target.value })}
              />
            )}
          </Field>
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
