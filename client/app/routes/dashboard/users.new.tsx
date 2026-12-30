import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import {
  createCustomFieldsDraft,
  CustomFieldsInputs,
  parseCustomFieldsDraft,
  type CustomFieldDraft,
} from "@/components/custom-fields";
import { ErrorMessage, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useAccess } from "../../contexts/auth-context";
import { adminApi } from "../../lib/auth-client";
import { can, unwrap, userCustomFields } from "../../lib/dashboard-api";
import { getErrorMessage } from "../../lib/hooks";

export default function CreateUserPage() {
  const navigate = useNavigate();
  const access = useAccess();
  const { userRoles, defaultRole } = access;
  const editableFields = access.customFields.user.filter(
    (field) => field.isEditable
  );
  const canSetRole = can(access, "user", "set-role") && userRoles.length > 0;
  const [initialDraft] = useState<CustomFieldDraft>(() =>
    createCustomFieldsDraft(editableFields, {}, "create")
  );
  const [customDraft, setCustomDraft] =
    useState<CustomFieldDraft>(initialDraft);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const role = form.get("role");
    const password = String(form.get("password"));
    if (password !== form.get("confirmPassword")) {
      setError("Passwords do not match");
      return;
    }
    let customData: Record<string, unknown> = {};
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
      customData = parsed.values;
    }
    setIsSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      let data: Record<string, unknown> | undefined;
      if (editableFields.length > 0) {
        const checked = await userCustomFields.check(customData);
        if (Object.keys(checked.fields).length > 0) data = checked.fields;
      }
      const { user } = await unwrap(
        adminApi.createUser({
          email: String(form.get("email")),
          password,
          name: String(form.get("name")),
          // Without a role, the server uses its default role.
          ...(role && { role: String(role) as "user" | "admin" }),
          ...(data && { data }),
        })
      );
      navigate(`/users/${encodeURIComponent(user.id)}`);
    } catch (err) {
      setError(getErrorMessage(err));
      setIsSubmitting(false);
    }
  };

  if (!can(access, "user", "create")) {
    return (
      <p className="text-muted-foreground">Your role cannot create users.</p>
    );
  }
  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader title="Create user" back={{ to: "/users", label: "Users" }} />
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <Card>
        <form onSubmit={handleSubmit} className="grid gap-4 p-5">
          <Field label="Name">
            {(control) => <Input {...control} name="name" autoFocus />}
          </Field>
          <Field label="Email address">
            {(control) => (
              <Input {...control} name="email" type="email" required />
            )}
          </Field>
          <Field label="Password" hint="At least 8 characters">
            {(control) => (
              <Input
                {...control}
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            )}
          </Field>
          <Field label="Confirm password">
            {(control) => (
              <Input
                {...control}
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
              />
            )}
          </Field>
          {canSetRole && (
            <Field label="Role">
              {(control) => (
                <Select
                  {...control}
                  name="role"
                  defaultValue={
                    userRoles.includes(defaultRole) ? defaultRole : ""
                  }
                >
                  {!userRoles.includes(defaultRole) && (
                    <option value="">Default ({defaultRole})</option>
                  )}
                  {userRoles.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </Select>
              )}
            </Field>
          )}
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
              <Link to="/users">Cancel</Link>
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              Create user
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
