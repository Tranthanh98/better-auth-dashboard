import { APIError, createAuthEndpoint } from "better-auth/api";
import { getAsset, renderPage } from "../ui/page.js";
import type { ThemeOptions } from "./theme.js";

const UI_PATH = "/dashboard";
const ASSET_PREFIX = "assets/";

export interface UiOptions {
  title?: string;
  theme?: ThemeOptions;
  loginUrl?: string;
}

/** Public endpoints: they serve the static UI and never include user data. */
export function createUiEndpoints(options: UiOptions) {
  const servePage = (baseURL: string): Response => {
    const authPath = new URL(baseURL).pathname.replace(/\/+$/, "");
    const page = renderPage({
      ...options,
      basePath: `${authPath}${UI_PATH}`,
      authUrl: authPath || "/",
    });
    return new Response(page.body, { headers: page.headers });
  };

  return {
    dashboardPage: createAuthEndpoint(UI_PATH, { method: "GET" }, async (ctx): Promise<Response> =>
      servePage(ctx.context.baseURL)
    ),
    dashboardRoute: createAuthEndpoint(
      `${UI_PATH}/**:path`,
      { method: "GET" },
      async (ctx): Promise<Response> => {
        const path = (ctx.params as { path?: string } | undefined)?.path ?? "";
        if (!path.startsWith(ASSET_PREFIX)) {
          return servePage(ctx.context.baseURL);
        }
        const asset = getAsset(path.slice(ASSET_PREFIX.length));
        if (!asset) throw new APIError("NOT_FOUND");
        return new Response(asset.body, { headers: asset.headers });
      }
    ),
  };
}
