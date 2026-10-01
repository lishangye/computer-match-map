import { createFileRoute } from "@tanstack/react-router";
import { mailConfigured } from "@/lib/auth/mailer";

/**
 * Whether recovery mail can actually leave this deployment.
 *
 * The reset form needs this to avoid telling a visitor "no email was sent" on a
 * site where one was — and, just as importantly, to say so plainly on a site
 * where it was not. The previous version asserted "no mail service" as a static
 * string, which was a lie on any deployment that has one configured.
 *
 * It leaks nothing that a visitor cannot learn by requesting a reset themselves:
 * either a mail arrives or it does not.
 */
export const Route = createFileRoute("/api/mail-status")({
  server: {
    handlers: {
      GET: () =>
        Response.json(
          { ok: true as const, data: { configured: mailConfigured() } },
          // Infra state, not per-user: a short shared cache is enough and avoids
          // turning every page view into a fresh server call.
          { headers: { "Cache-Control": "no-store" } },
        ),
    },
  },
});
