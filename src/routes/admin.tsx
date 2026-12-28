import { createFileRoute, redirect } from "@tanstack/react-router";

/** Legacy thin /admin → full admin console surface. */
export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  beforeLoad: () => {
    throw redirect({ to: "/admin-console" });
  },
  component: () => null,
});
