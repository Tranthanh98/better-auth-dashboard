import "dotenv/config";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import cors from "cors";
import express from "express";
import { auth } from "./auth.js";

const app = express();
const port = process.env.PORT || 3000;

// Only needed for the client dev server, which runs on another origin.
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);
app.all("/api/auth/*splat", toNodeHandler(auth));

// Impersonating a user returns to the app's home page.
app.get("/", async (req, res) => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  res.type("text").send(
    session ? `Signed in as ${session.user.email}` : "Not signed in"
  );
});

app.listen(port, () => {
  console.log(`Dashboard: http://localhost:${port}/api/auth/dashboard`);
});
