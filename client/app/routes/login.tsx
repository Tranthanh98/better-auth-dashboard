import { useState, type FormEvent } from "react";
import { Navigate, useLocation, type Path } from "react-router";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useAuth } from "../contexts/auth-context";
import { config } from "../lib/config";

export default function LoginPage() {
  const { state, login } = useAuth();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const from =
    (location.state as { from?: Partial<Path> } | null)?.from ?? "/";
  const isLoading = state.status === "loading";

  // Every other state, including "denied", is handled by the dashboard.
  if (!isLoading && state.status !== "signed-out") {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setIsSubmitting(true);
    setError(await login(String(form.get("email")), String(form.get("password"))));
    setIsSubmitting(false);
  };

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="grid w-full max-w-sm gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{config.title}</h1>
          <p className="text-muted-foreground mt-1">
            Sign in with your admin account
          </p>
        </div>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <form onSubmit={handleSubmit} className="grid gap-4">
          <Field label="Email address">
            {(control) => (
              <Input
                {...control}
                name="email"
                type="email"
                autoComplete="email"
                required
              />
            )}
          </Field>
          <Field label="Password">
            {(control) => (
              <Input
                {...control}
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            )}
          </Field>
          <Button type="submit" disabled={isSubmitting || isLoading}>
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
}
