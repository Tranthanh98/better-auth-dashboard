import { adminClient, organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { config } from "./config";

const isPath = config.authUrl.startsWith("/");

export const authClient = createAuthClient({
  // Same-origin setups use the address the dashboard was opened on.
  baseURL: isPath ? window.location.origin : config.authUrl,
  ...(isPath ? { basePath: config.authUrl } : {}),
  plugins: [adminClient(), organizationClient()],
});

export const adminApi = authClient.admin;
export const organizationApi = authClient.organization;

export interface User {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  emailVerified: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  banned: boolean;
  banReason: string | null;
  banExpires: Date | string | null;
  role: string | null;
}

export interface Session {
  id: string;
  userId: string;
  expiresAt: Date | string;
  token: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  memberCount: number;
  customFields?: Record<string, unknown>;
}

export interface Member {
  id: string;
  userId: string;
  organizationId: string;
  role: string;
  createdAt: string;
  /** Null when the admin may not list users. */
  user: Pick<User, "id" | "name" | "email" | "image"> | null;
  customFields?: Record<string, unknown>;
}

export interface Invitation {
  /** Null when the admin may not manage organizations. */
  id: string | null;
  /** Null when the admin may not list users. */
  email: string | null;
  role: string;
  status: "pending" | "accepted" | "rejected" | "canceled";
  expiresAt: string;
}

export interface Team {
  id: string;
  name: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string | null;
  memberCount: number;
  customFields?: Record<string, unknown>;
}

export interface TeamMember {
  id: string;
  teamId: string;
  userId: string;
  createdAt: string | null;
  /** Null when the admin may not list users. */
  user: Pick<User, "id" | "name" | "email" | "image"> | null;
}
