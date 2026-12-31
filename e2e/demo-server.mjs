// Serves the built demo/dist strictly under /demo/ as static files, matching
// GitHub Pages / subfolder hosting with no SPA rewrites and no /api/auth backend.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.PORT || 4305);
const mount = "/demo";
const distDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../demo/dist"
);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${port}`);
  if (url.pathname === mount) {
    res.writeHead(302, { Location: `${mount}/` });
    res.end();
    return;
  }
  if (!url.pathname.startsWith(`${mount}/`)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const rel = url.pathname.slice(mount.length + 1) || "index.html";
  const filePath = resolve(distDir, rel);
  if (
    !filePath.startsWith(distDir) ||
    !existsSync(filePath) ||
    !statSync(filePath).isFile()
  ) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const contentType = MIME[extname(filePath)] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType });
  createReadStream(filePath).pipe(res);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Demo static server ready at http://127.0.0.1:${port}${mount}/`);
});
