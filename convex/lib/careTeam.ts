import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

/**
 * A doctor has a care relationship with a patient when the patient is assigned
 * to them, or once they share at least one appointment that wasn't cancelled.
 * Only doctors on the patient's care team can read or write clinical data.
 */
export async function hasCareRelationship(
  ctx: Ctx,
  doctorId: Id<"users">,
  patientId: Id<"users">,
) {
  const assignment = await ctx.db
    .query("doctorPatientAssignments")
    .withIndex("by_doctorId_and_patientId", (q) =>
      q.eq("doctorId", doctorId).eq("patientId", patientId),
    )
    .first();
  if (assignment) {
    return true;
  }
  for await (const appointment of ctx.db
    .query("appointments")
    .withIndex("by_doctorId_and_patientId", (q) =>
      q.eq("doctorId", doctorId).eq("patientId", patientId),
    )) {
    if (appointment.status !== "cancelled") {
      return true;
    }
  }
  return false;
}

/**
 * Who may read a patient's clinical data (medical records, prescriptions,
 * health profile): the patient, or a doctor on their care team. Admins manage
 * accounts but are deliberately not given clinical access.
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
