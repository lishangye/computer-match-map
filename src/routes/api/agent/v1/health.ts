import { createFileRoute } from "@tanstack/react-router";
import {
  AGENT_API_VERSION,
  corsPreflight,
  jsonOk,
} from "@/lib/agent/auth.server";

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
          },
          { request },
        ),
    },
  },
});
