import { createDemoRuntime, type DemoRuntime } from "./auth";
import { DEMO_ADMIN_ID } from "./seed";

const AUTH_PREFIX = "/api/auth";

function createAbortError(signal?: AbortSignal | null) {
  if (signal?.reason !== undefined) return signal.reason;
  return new DOMException("The operation was aborted.", "AbortError");
}

function isSameOriginAuthUrl(url: URL) {
  return (
    url.origin === window.location.origin &&
    (url.pathname === AUTH_PREFIX || url.pathname.startsWith(`${AUTH_PREFIX}/`))
  );
}

function resolveRequestUrl(input: RequestInfo | URL): URL {
  if (input instanceof Request) return new URL(input.url, window.location.href);
  if (input instanceof URL) return input;
  return new URL(input, window.location.href);
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export interface DemoController {
  reset: () => Promise<void>;
}

/**
 * Intercepts same-origin `/api/auth/*` fetches and passes them one at a time
 * to the in-browser Better Auth instance. Browsers lack AsyncLocalStorage, so
 * serializing requests keeps Better Auth's request context isolated.
 */
export function installDemoFetch(initialRuntime: DemoRuntime): DemoController {
  const originalFetch = window.fetch.bind(window);
  let runtime = initialRuntime;
  let activeToken = initialRuntime.adminToken;
  let impersonatedToken: string | null = null;
  let queueTail: Promise<void> = Promise.resolve();

  function enqueue<T>(
    run: () => Promise<T>,
    signal?: AbortSignal | null
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(createAbortError(signal));
    }

    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        reject(createAbortError(signal));
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      const finish = (outcome: () => void) => {
        signal?.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        outcome();
      };

      // Always keep the queue chain resolved so one error or abort never stalls later requests.
      queueTail = queueTail.then(async () => {
        if (settled || signal?.aborted) {
          finish(() => reject(createAbortError(signal)));
          return;
        }
        try {
          const result = await run();
          finish(() => resolve(result));
        } catch (error) {
          finish(() => reject(error));
        }
      });
    });
  }

  async function resetRuntime() {
    runtime = await createDemoRuntime(window.location.origin);
    activeToken = runtime.adminToken;
    impersonatedToken = null;
  }

  async function buildAuthRequest(
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    url: URL
  ): Promise<Request> {
    const base = input instanceof Request ? input : null;
    const method = (init?.method ?? base?.method ?? "GET").toUpperCase();
    const headers = new Headers(base?.headers);
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) =>
        headers.set(key, value)
      );
    }
    if (activeToken && !headers.has("authorization")) {
      headers.set("authorization", `Bearer ${activeToken}`);
    }

    const requestInit: RequestInit = { method, headers };
    if (method !== "GET" && method !== "HEAD") {
      if (init?.body !== undefined) {
        requestInit.body = init.body;
      } else if (base && base.body !== null) {
        requestInit.body = await base.clone().arrayBuffer();
      }
    }
    return new Request(url.href, requestInit);
  }

  async function handleAuthRequest(
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    url: URL
  ): Promise<Response> {
    const req = await buildAuthRequest(input, init, url);
    const subpath = url.pathname.slice(AUTH_PREFIX.length);

    if (req.method === "POST" && subpath === "/admin/stop-impersonating") {
      const ctx = await runtime.auth.$context;
      if (impersonatedToken) {
        await ctx.internalAdapter
          .deleteSession(impersonatedToken)
          .catch(() => {});
        impersonatedToken = null;
      }
      activeToken = runtime.adminToken;
      const [user, session] = await Promise.all([
        ctx.internalAdapter.findUserById(DEMO_ADMIN_ID),
        ctx.internalAdapter.findSession(runtime.adminToken),
      ]);
      return jsonResponse({ user, session: session?.session ?? null });
    }

    if (req.method === "POST" && subpath === "/sign-out") {
      await runtime.auth.handler(req).catch(() => {});
      await resetRuntime();
      queueMicrotask(() => window.dispatchEvent(new Event("demo:reset")));
      return jsonResponse({ success: true });
    }

    const response = await runtime.auth.handler(req);

    if (
      req.method === "POST" &&
      subpath === "/admin/impersonate-user" &&
      response.ok
    ) {
      const payload = (await response
        .clone()
        .json()
        .catch(() => null)) as { session?: { token?: string } } | null;
      if (payload?.session?.token) {
        impersonatedToken = payload.session.token;
        activeToken = payload.session.token;
      }
    }

    return response;
  }

  window.fetch = function demoFetch(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    const url = resolveRequestUrl(input);
    if (!isSameOriginAuthUrl(url)) {
      return originalFetch(input, init);
    }
    const signal =
      init?.signal ?? (input instanceof Request ? input.signal : undefined);
    return enqueue(() => handleAuthRequest(input, init, url), signal);
  };

  return {
    reset: () =>
      enqueue(async () => {
        await resetRuntime();
        window.dispatchEvent(new Event("demo:reset"));
      }),
  };
}
