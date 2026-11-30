import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { logAudit } from "./audit";
import { notify } from "./notify";

type Ctx = QueryCtx | MutationCtx;

export async function getAssignment(
  ctx: Ctx,
  doctorId: Id<"users">,
  patientId: Id<"users">,
) {
  return await ctx.db
    .query("doctorPatientAssignments")
    .withIndex("by_doctorId_and_patientId", (q) =>
      q.eq("doctorId", doctorId).eq("patientId", patientId),
    )
    .first();
}

/**
 * A doctor is on a patient's care team only while the patient is assigned to
 * them. Admins assign doctors; booking an appointment assigns automatically.
 * Clinical data and messaging are gated on this.
 */
export async function hasCareRelationship(
  ctx: Ctx,
  doctorId: Id<"users">,
  patientId: Id<"users">,
) {
  return (await getAssignment(ctx, doctorId, patientId)) !== null;
}

/**
 * Creates the assignment if it doesn't exist yet. Returns true when a new
 * assignment was made.
 */
export async function ensureAssignment(
  ctx: MutationCtx,
  actor: Doc<"users">,
  doctorId: Id<"users">,
  patientId: Id<"users">,
  reason: "admin" | "appointment",
) {
  if (await getAssignment(ctx, doctorId, patientId)) {
    return false;
  }
  const assignmentId = await ctx.db.insert("doctorPatientAssignments", {
    doctorId,
    patientId,
    assignedAt: Date.now(),
  });
  await logAudit(ctx, actor, {
    action:
      reason === "admin" ? "assignment.created" : "assignment.created_by_booking",
    entityType: "assignment",
    entityId: assignmentId,
    patientId,
    details: `Doctor ${doctorId}`,
  });
  const [doctor, patient] = await Promise.all([
    ctx.db.get(doctorId),
    ctx.db.get(patientId),
  ]);
  await notify(ctx, doctorId, {
    type: "account",
    title: "New patient assigned",
    body: `${patient?.name ?? "A patient"} is now assigned to you.`,
  });
  await notify(ctx, patientId, {
    type: "account",
    title: "New doctor assigned",
    body: `Dr. ${doctor?.name ?? "a doctor"} is now part of your care team.`,
  });
  return true;
}

/**
 * Who may read a patient's clinical data (medical records, prescriptions,
 * health profile): the patient, or a doctor assigned to them. Admins manage
 * accounts and assignments but are deliberately not given clinical access.
 */
export async function canViewPatientClinicalData(
  ctx: Ctx,
  viewer: Doc<"users">,
  patientId: Id<"users">,
) {
  if (viewer.role === "patient") {
    return viewer._id === patientId;
  }
  if (viewer.role === "doctor") {
    return await hasCareRelationship(ctx, viewer._id, patientId);
  }
  return false;
}

export async function requireActivePatient(ctx: Ctx, patientId: Id<"users">) {
  const patient = await ctx.db.get(patientId);
  if (!patient || patient.role !== "patient") {
    throw new Error("Patient not found.");
  }
  return patient;
}
