import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireRole, requireUser } from "./lib/permissions";
import { canViewPatientClinicalData } from "./lib/careTeam";
import { logAudit } from "./lib/audit";

const entityTypeFilter = v.union(
  v.literal("user"),
  v.literal("patient_profile"),
  v.literal("doctor_profile"),
  v.literal("appointment"),
  v.literal("medical_record"),
  v.literal("prescription"),
  v.literal("message"),
  v.literal("assignment"),
  v.literal("session"),
  v.literal("system"),
);

export const getAuditLogs = query({
  args: { entityType: v.optional(entityTypeFilter) },
  handler: async (ctx, { entityType }) => {
    await requireRole(ctx, ["admin"]);
    const logs = entityType
      ? await ctx.db
          .query("auditLogs")
          .withIndex("by_entityType_and_createdAt", (q) =>
            q.eq("entityType", entityType),
          )
          .order("desc")
          .take(300)
      : await ctx.db
          .query("auditLogs")
          .withIndex("by_createdAt")
          .order("desc")
          .take(300);

    // Resolve each distinct user once instead of once per row.
    const userIds = new Set(
      logs.flatMap((log) => [log.actorId, log.patientId]).filter((id) => id !== undefined),
    );
    const names = new Map<string, string>();
    await Promise.all(
      [...userIds].map(async (id) => {
        const user = await ctx.db.get(id);
        names.set(id, user?.name ?? "Unknown user");
      }),
    );

    return logs.map((log) => ({
      ...log,
      actorName: log.actorId ? (names.get(log.actorId) ?? "Unknown user") : "System",
      patientName: log.patientId ? (names.get(log.patientId) ?? null) : null,
    }));
  },
});

/**
 * Queries can't write, so screens that display sensitive data call this when
 * they open to leave an access trail. Authorization is re-checked here so a
 * log entry is only written for access the viewer actually has.
 */
export const recordAccess = mutation({
  args: {
    kind: v.union(v.literal("patient_chart"), v.literal("message_review")),
    patientId: v.optional(v.id("users")),
  },
  handler: async (ctx, { kind, patientId }) => {
    const viewer = await requireUser(ctx);
    if (kind === "patient_chart") {
      if (!patientId) {
        throw new Error("Choose a patient.");
      }
      if (!(await canViewPatientClinicalData(ctx, viewer, patientId))) {
        throw new Error("You don't have access to this patient's records.");
      }
      // A patient opening their own chart isn't worth an entry.
      if (viewer._id === patientId) {
        return;
      }
      await logAudit(ctx, viewer, {
        action: "patient_chart.viewed",
        entityType: "medical_record",
        patientId,
      });
      return;
    }

    if (viewer.role !== "admin") {
      return;
    }
    await logAudit(ctx, viewer, {
      action: "messages.reviewed_by_admin",
      entityType: "message",
    });
  },
});
