import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { auth } from "./auth.mjs";

const app = new Hono();
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
serve({ fetch: app.fetch, port: Number(process.env.PORT) });
