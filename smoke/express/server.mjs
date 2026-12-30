import { toNodeHandler } from "better-auth/node";
import express from "express";
import { auth } from "./auth.mjs";

const app = express();
app.all("/api/auth/*splat", toNodeHandler(auth));
app.listen(Number(process.env.PORT));
