import { useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useAuth } from "../contexts/auth-context";
import { firstAdminSetup } from "../lib/dashboard-api";
import { getErrorMessage } from "../lib/hooks";

const HELP_URL =
  "https://github.com/Tranthanh98/better-auth-dashboard/tree/master/packages/express-adapter#create-the-first-admin";

/** For signed-in users of an app that has no admin yet. */
export function FirstAdminSetup({ role }: { role: string }) {
  const { refresh, logout } = useAuth();
  const [hasCode, setHasCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(getErrorMessage(err));
    }
    setIsBusy(false);
  };
  const createCode = () =>
    run(async () => {
      await firstAdminSetup.createCode();
      setHasCode(true);
    });
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code"));
    void run(async () => {
      await firstAdminSetup.complete(code);
      await refresh();
    });
  };

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="grid w-full max-w-sm gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">No admin yet</h1>
          <p className="text-muted-foreground mt-1">
            Is this your app? Become its first admin, with the role “{role}”. To
            prove it, enter a code from your server’s log.
          </p>
        </div>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {!hasCode && (
          <div className="grid gap-2">
            <Button onClick={() => void createCode()} disabled={isBusy}>
              Write a code to the server log
            </Button>
            <Button variant="outline" onClick={() => setHasCode(true)}>
              I have a code
            </Button>
          </div>
        )}
        {hasCode && (
          <form onSubmit={handleSubmit} className="grid gap-4">
            <Field
              label="Code"
              hint={
                <>
                  Look where your server prints its messages, such as your
                  terminal or your host’s logs. The code works for 15 minutes.{" "}
                  <a
                    href={HELP_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-foreground underline underline-offset-4"
                  >
                    No code in the log?
                  </a>
                </>
              }
            >
              {(control) => (
                <Input
                  {...control}
                  name="code"
                  className="font-mono"
                  placeholder="XXXX-XXXX-XXXX-XXXX"
                  autoComplete="off"
                  autoFocus
                  required
                />
              )}
            </Field>
            <Button type="submit" disabled={isBusy}>
              Become admin
            </Button>
            <Button
              variant="outline"
              onClick={() => void createCode()}
              disabled={isBusy}
            >
              Write a new code
            </Button>
          </form>
        )}
        <button
          type="button"
          onClick={() => void logout()}
          className="text-muted-foreground hover:text-foreground justify-self-center underline-offset-4 hover:underline"
        >
          Sign out
        </button>
      </div>
    </main>
  );
}
