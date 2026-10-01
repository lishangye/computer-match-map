import { createFileRoute } from "@tanstack/react-router";
import {
  AGENT_API_VERSION,
  corsPreflight,
  jsonOk,
} from "@/lib/agent/auth.server";

/**
 * `/api/agent/v1/health` — unauthenticated liveness plus the endpoint index.
 *
 * The index is here rather than only in the docs because a client that cannot
 * discover which resources exist has to probe each one with a real token to
 * find out, and a 403 and a 404 are indistinguishable to a naive client. Naming
 * the endpoints, and marking which ones need a user-bound token, lets a caller
 * plan its calls before spending a request.
 */
const ENDPOINTS = [
  { method: "GET", path: "/api/agent/v1/contests", scope: "contests:read", userBound: false },
  { method: "POST", path: "/api/agent/v1/contests", scope: "contests:write", userBound: false },
  { method: "GET", path: "/api/agent/v1/contests/:slug", scope: "contests:read", userBound: false },
  { method: "PUT", path: "/api/agent/v1/contests/:slug", scope: "contests:write", userBound: false },
  { method: "DELETE", path: "/api/agent/v1/contests/:slug", scope: "contests:write", userBound: false },
  { method: "GET", path: "/api/agent/v1/notices", scope: "notices:read", userBound: false },
  { method: "GET", path: "/api/agent/v1/reminders", scope: "reminders:read", userBound: false, note: "?scope=all works unbound; the default needs a user-bound token" },
  { method: "GET", path: "/api/agent/v1/favorites", scope: "contests:read", userBound: true },
  { method: "POST", path: "/api/agent/v1/favorites", scope: "contests:write", userBound: true },
  { method: "DELETE", path: "/api/agent/v1/favorites", scope: "contests:write", userBound: true },
  { method: "GET", path: "/api/agent/v1/notes", scope: "contests:read", userBound: true },
  { method: "GET", path: "/api/agent/v1/notes/:slug", scope: "contests:read", userBound: true },
  { method: "PUT", path: "/api/agent/v1/notes/:slug", scope: "contests:write", userBound: true },
  { method: "POST", path: "/api/agent/v1/feedback", scope: "feedback:write", userBound: false },
] as const;

export const Route = createFileRoute("/api/agent/v1/health")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      GET: async ({ request }) =>
        jsonOk(
          {
            status: "ok",
            version: AGENT_API_VERSION,
            service: "contest-atlas-agent",
            endpoints: ENDPOINTS,
          },
          { request },
        ),
    },
  },
});
