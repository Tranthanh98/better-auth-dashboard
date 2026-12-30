import { ui } from "../generated/ui.js";
import type { ThemeOptions } from "../plugin/theme.js";

export interface PageOptions {
  /** Path the UI is served from, without a trailing slash. */
  basePath: string;
  /** Better Auth URL: a path on the same origin, or an absolute URL. */
  authUrl: string;
  title?: string;
  theme?: ThemeOptions;
  loginUrl?: string;
}

const DEFAULT_TITLE = "Better Auth Admin";

const files = new Map([
  ...[ui.script, ...ui.chunks].map(
    (file) =>
      [file.name, { ...file, type: "text/javascript; charset=utf-8" }] as const
  ),
  [ui.style.name, { ...ui.style, type: "text/css; charset=utf-8" }],
]);

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toInlineJson(value: unknown) {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`
  );
}

export function renderPage(options: PageOptions) {
  const title = options.title || DEFAULT_TITLE;
  const connect = ["'self'"];
  if (/^https?:\/\//.test(options.authUrl)) {
    connect.push(new URL(options.authUrl).origin);
  }
  const assets = escapeHtml(`${options.basePath}/assets`);
  const body = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>${escapeHtml(title)}</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="${assets}/${ui.style.name}" />
    <script id="better-auth-admin-config" type="application/json">${toInlineJson({ ...options, title })}</script>
    <script type="module" src="${assets}/${ui.script.name}"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;
  return {
    body,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data: https: http:",
        `connect-src ${connect.join(" ")}`,
        "form-action 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join("; "),
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
    },
  };
}

export function getAsset(name: string) {
  const file = files.get(name);
  if (!file) return null;
  return {
    body: file.content,
    headers: {
      "Content-Type": file.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  };
}
