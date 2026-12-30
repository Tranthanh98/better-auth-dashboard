import type { ReactNode } from "react";
import type { User } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

const TONES = {
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

export function Status({
  tone,
  children,
}: {
  tone: keyof typeof TONES;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-sm", TONES[tone])} />
      {children}
    </span>
  );
}

export function UserStatus({
  user,
}: {
  user: Pick<User, "banned" | "emailVerified">;
}) {
  if (user.banned) return <Status tone="destructive">Banned</Status>;
  if (!user.emailVerified) return <Status tone="warning">Unverified</Status>;
  return <Status tone="success">Active</Status>;
}
