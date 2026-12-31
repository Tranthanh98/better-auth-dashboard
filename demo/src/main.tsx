function showStartupError(error: unknown) {
  const root = document.getElementById("root");
  if (!root) return;
  const detail =
    error instanceof Error && error.message
      ? error.message
      : "The browser could not initialize the sample database.";
  root.replaceChildren();

  const main = document.createElement("main");
  main.className = "demo-status";
  main.setAttribute("role", "alert");

  const card = document.createElement("div");
  card.className = "demo-status-card";

  const title = document.createElement("h1");
  title.className = "demo-status-title";
  title.textContent = "Could not start the live demo";

  const message = document.createElement("p");
  message.className = "demo-status-detail";
  message.textContent = detail;

  const links = document.createElement("div");
  links.className = "demo-status-links";

  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "demo-status-btn";
  retry.textContent = "Reload demo";
  retry.addEventListener("click", () => window.location.reload());

  const home = document.createElement("a");
  home.className = "demo-status-link";
  home.href = "https://better-auth-panel.bythanh.dev/";
  home.textContent = "Visit website";

  links.append(retry, home);
  card.append(title, message, links);
  main.append(card);
  root.append(main);
}

async function boot() {
  const resetButton = document.getElementById(
    "demo-reset"
  ) as HTMLButtonElement | null;
  if (resetButton) resetButton.disabled = true;

  const [{ createDemoRuntime }, { installDemoFetch }] = await Promise.all([
    import("./auth"),
    import("./fetch-layer"),
  ]);
  const runtime = await createDemoRuntime(window.location.origin);
  const controller = installDemoFetch(runtime);

  if (resetButton) {
    resetButton.disabled = false;
    resetButton.addEventListener("click", () => {
      resetButton.disabled = true;
      void controller
        .reset()
        .catch(() => window.location.reload())
        .finally(() => {
          resetButton.disabled = false;
        });
    });
  }

  await import("../../client/app/main");
}

void boot().catch(showStartupError);
