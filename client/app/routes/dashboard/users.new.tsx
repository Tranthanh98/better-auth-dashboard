import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ErrorMessage, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useAccess } from "../../contexts/auth-context";
import { adminApi } from "../../lib/auth-client";
import { can, unwrap } from "../../lib/dashboard-api";
import { getErrorMessage } from "../../lib/hooks";

export default function CreateUserPage() {
  const navigate = useNavigate();
  const access = useAccess();
  const { userRoles, defaultRole } = access;
  const canSetRole = can(access, "user", "set-role") && userRoles.length > 0;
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
    setIsSubmitting(true);
    setError(null);
    try {
      const { user } = await unwrap(
        adminApi.createUser({
          email: String(form.get("email")),
          password,
          name: String(form.get("name")),
          // Without a role, the server uses its default role.
          ...(role && { role: String(role) as "user" | "admin" }),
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
            {(control) => <Input {...control} name="email" type="email" required />}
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
                  defaultValue={userRoles.includes(defaultRole) ? defaultRole : ""}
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
