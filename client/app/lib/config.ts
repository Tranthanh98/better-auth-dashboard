interface RuntimeConfig {
  basePath: string;
  authUrl: string;
  title: string;
  loginUrl?: string;
  theme?: {
    accent?: string;
    logo?: string;
    radius?: number;
    defaultMode?: "light" | "dark" | "system";
  };
}

/** The server injects the configuration; a standalone build uses env variables. */
function readConfig(): RuntimeConfig {
  const element = document.getElementById("better-auth-admin-config");
  if (element?.textContent) {
    return JSON.parse(element.textContent) as RuntimeConfig;
  }
  return {
    basePath: "",
    authUrl: import.meta.env.VITE_AUTH_API_URL || "http://localhost:3000",
    title: "Better Auth Admin",
    loginUrl: import.meta.env.VITE_LOGIN_URL || undefined,
  };
}

export const config = readConfig();

/** The app's login page, set to return to the current dashboard page. */
export function getLoginRedirect() {
  if (!config.loginUrl) return null;
  const url = new URL(config.loginUrl, window.location.origin);
  const { origin, pathname, search } = window.location;
  const returnPath = `${pathname}${search}`;
  url.searchParams.set(
    "callbackURL",
    url.origin === origin ? returnPath : `${origin}${returnPath}`
  );
  return url.href;
}
