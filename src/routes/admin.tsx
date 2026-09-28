import { createFileRoute, redirect } from "@tanstack/react-router";

/** Legacy thin /admin → full admin console surface. */
export const Route = createFileRoute("/admin")({
  beforeLoad: () => {
    throw redirect({ to: "/admin-console" });
  },
  component: () => null,
});
