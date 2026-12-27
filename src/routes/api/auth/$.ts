import { createFileRoute } from "@tanstack/react-router";
import { guardAuthPost } from "@/lib/auth/guard.server";
import { auth } from "@/lib/auth/server";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => {
        // Session reads must reflect a revocation immediately; skip the signed
        // cookie cache for `/get-session` (the client refresh still re-primes
        // the cache from this authoritative read).
        const url = new URL(request.url);
        if (url.pathname.replace(/\/+$/, "") === "/api/auth/get-session") {
          url.searchParams.set("disableCookieCache", "true");
          return auth.handler(new Request(url.toString(), request));
        }
        return auth.handler(request);
      },
      // Credential endpoints pass through the persistent DB-backed guard
      // (per-email lockout, per-IP brute-force burst, password policy); every
      // other Better Auth route — and GET /get-session / sign-out — is
      // forwarded unchanged.
      POST: ({ request }) => guardAuthPost(request, (req) => auth.handler(req)),
    },
  },
});
