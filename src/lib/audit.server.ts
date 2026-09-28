import { getSql } from "@/lib/db";

export type AuditInput = {
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  detail?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

/** Fire-and-forget friendly: never throws to callers (logs on failure). */
export async function writeAudit(input: AuditInput): Promise<void> {
  try {
    const sql = await getSql();
    const detailJson = input.detail ? JSON.stringify(input.detail) : null;
    await sql`
      insert into audit_logs (actor_id, action, target_type, target_id, detail, ip_address, user_agent)
      values (
        ${input.actorId ?? null},
        ${input.action},
        ${input.targetType ?? null},
        ${input.targetId ?? null},
        ${detailJson}::jsonb,
        ${input.ipAddress ?? null},
        ${input.userAgent ?? null}
      )
    `;
  } catch (err) {
    console.error("[audit] write failed:", err);
  }
}
