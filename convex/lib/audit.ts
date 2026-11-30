import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type AuditEntityType =
  | "user"
  | "patient_profile"
  | "doctor_profile"
  | "appointment"
  | "medical_record"
  | "prescription"
  | "message"
  | "assignment"
  | "session"
  | "system";

/**
 * Writes an append-only audit entry in the same transaction as the change it
 * describes, so a change can't commit without its log entry (or vice versa).
 * Never put clinical free text (notes, message bodies) in `details`.
 */
export async function logAudit(
  ctx: MutationCtx,
  actor: Doc<"users"> | null,
  entry: {
    action: string;
    entityType: AuditEntityType;
    entityId?: string;
    patientId?: Id<"users">;
    details?: string;
  },
) {
  await ctx.db.insert("auditLogs", {
    actorId: actor?._id,
    actorRole: actor?.role ?? "system",
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    patientId: entry.patientId,
    details: entry.details,
    createdAt: Date.now(),
  });
}
