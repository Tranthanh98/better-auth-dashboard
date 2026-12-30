import { Router } from "express";
import { getAsset, renderPage } from "./ui/page.js";

export interface BetterAuthAdminOptions {
  /**
   * The base URL of your Better Auth server
   * @example "http://localhost:3000" or "https://api.example.com"
   */
  authUrl: string;

  /**
   * Optional title for the admin dashboard
   * @default "Better Auth Admin"
   */
  title?: string;
}

/**
 * Serves the dashboard UI from an Express app. It works with any Better Auth
 * server that has the admin plugin, but organization pages also need the
 * `adminDashboard()` plugin there.
 *
 * @deprecated Add `adminDashboard()` from `better-auth-admin/plugin` to your
 * Better Auth plugins instead. It works with every framework and serves the UI
 * itself.
 */
export function betterAuthAdmin(options: BetterAuthAdminOptions): Router {
  const router = Router();

  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const assetName = req.path.match(/^\/assets\/(.+)$/)?.[1];
    if (assetName === undefined) {
      const page = renderPage({
        basePath: req.baseUrl,
        authUrl: options.authUrl,
        title: options.title,
      });
      res.set(page.headers).send(page.body);
      return;
    }
    const asset = getAsset(assetName);
    if (!asset) {
      res.status(404).type("text").send("Not found");
      return;
    }
    res.set(asset.headers).send(asset.body);
  });

  return router;
}

export default betterAuthAdmin;
