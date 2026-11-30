import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireRole } from "./lib/permissions";
import { ensureAssignment } from "./lib/careTeam";
import { getDoctorProfile } from "./lib/profiles";
import { logAudit } from "./lib/audit";
import { notify } from "./lib/notify";

/** Admin: every assignment with names, for the assignments screen. */
export const getAllAssignments = query({
  args: {},
  handler: async (ctx) => {
    await requireRole(ctx, ["admin"]);
    const assignments = await ctx.db.query("doctorPatientAssignments").take(1000);

    const userIds = new Set(
      assignments.flatMap((a) => [a.doctorId, a.patientId]),
    );
    const users = new Map<string, Doc<"users"> | null>();
    await Promise.all(
      [...userIds].map(async (id) => users.set(id, await ctx.db.get(id))),
    );

    return assignments
      .map((assignment) => {
        const doctor = users.get(assignment.doctorId);
        const patient = users.get(assignment.patientId);
        return {
          _id: assignment._id,
          doctorId: assignment.doctorId,
          patientId: assignment.patientId,
          assignedAt: assignment.assignedAt,
          doctorName: doctor?.name ?? "Unknown doctor",
          patientName: patient?.name ?? "Unknown patient",
          patientEmail: patient?.email ?? null,
          doctorActive: doctor?.isActive ?? false,
          patientActive: patient?.isActive ?? false,
        };
      })
      .sort(
        (a, b) =>
          a.doctorName.localeCompare(b.doctorName) ||
          a.patientName.localeCompare(b.patientName),
      );
  },
});

export const assignDoctor = mutation({
  args: { patientId: v.id("users"), doctorId: v.id("users") },
  handler: async (ctx, { patientId, doctorId }) => {
    const admin = await requireRole(ctx, ["admin"]);
    const [patient, doctor] = await Promise.all([
      ctx.db.get(patientId),
      ctx.db.get(doctorId),
    ]);
    if (!patient || patient.role !== "patient" || !patient.isActive) {
      throw new Error("Choose an active patient.");
    }
    if (!doctor || doctor.role !== "doctor" || !doctor.isActive) {
      throw new Error("Choose an active doctor.");
    }
    const created = await ensureAssignment(ctx, admin, doctorId, patientId, "admin");
    if (!created) {
      throw new Error(`${patient.name ?? "This patient"} is already assigned to Dr. ${doctor.name ?? "this doctor"}.`);
    }
  },
});

export const unassignDoctor = mutation({
  args: { assignmentId: v.id("doctorPatientAssignments") },
  handler: async (ctx, { assignmentId }) => {
    const admin = await requireRole(ctx, ["admin"]);
    const assignment = await ctx.db.get(assignmentId);
    if (!assignment) {
      throw new Error("Assignment not found.");
    }

    // Removing the doctor would lock them out of a patient they're still
    // due to see, so upcoming visits must be cancelled or reassigned first.
    const now = Date.now();
    const shared = await ctx.db
      .query("appointments")
      .withIndex("by_doctorId_and_patientId", (q) =>
        q.eq("doctorId", assignment.doctorId).eq("patientId", assignment.patientId),
      )
      .take(200);
    if (shared.some((a) => a.status === "scheduled" && a.scheduledAt > now)) {
      throw new Error(
        "This patient has upcoming appointments with this doctor. Cancel or move them first.",
      );
    }

    await ctx.db.delete(assignmentId);
    const [doctor, patient] = await Promise.all([
      ctx.db.get(assignment.doctorId),
      ctx.db.get(assignment.patientId),
    ]);
    await logAudit(ctx, admin, {
      action: "assignment.removed",
      entityType: "assignment",
      entityId: assignmentId,
      patientId: assignment.patientId,
      details: `Doctor ${assignment.doctorId}`,
    });
    await notify(ctx, assignment.doctorId, {
      type: "account",
      title: "Patient unassigned",
      body: `${patient?.name ?? "A patient"} is no longer assigned to you.`,
    });
    await notify(ctx, assignment.patientId, {
      type: "account",
      title: "Care team changed",
      body: `Dr. ${doctor?.name ?? "a doctor"} is no longer part of your care team.`,
    });
  },
});

/** Doctor: their assigned patients with the details needed at a glance. */
export const getMyAssignedPatients = query({
  args: {},
  handler: async (ctx) => {
    const doctor = await requireRole(ctx, ["doctor"]);
    const assignments = await ctx.db
      .query("doctorPatientAssignments")
      .withIndex("by_doctorId_and_patientId", (q) => q.eq("doctorId", doctor._id))
      .take(500);

    const patients = await Promise.all(
      assignments.map(async (assignment) => {
        const patient = await ctx.db.get(assignment.patientId);
        if (!patient) {
          return null;
        }
        const profile = await ctx.db
          .query("patientProfiles")
          .withIndex("by_userId", (q) => q.eq("userId", patient._id))
          .unique();
        const appointments = await ctx.db
          .query("appointments")
          .withIndex("by_doctorId_and_patientId", (q) =>
            q.eq("doctorId", doctor._id).eq("patientId", patient._id),
          )
          .take(100);
        return {
          _id: patient._id,
          name: patient.name ?? "Profile not completed",
          email: patient.email ?? null,
          isActive: patient.isActive,
          assignedAt: assignment.assignedAt,
          dateOfBirth: profile?.dateOfBirth ?? null,
          phone: profile?.phone ?? null,
          bloodType: profile?.bloodType ?? null,
          allergies: profile?.allergies ?? null,
          chronicConditions: profile?.chronicConditions ?? null,
          // The client picks "next" / "last" against its own clock.
          appointmentTimes: appointments
            .filter((a) => a.status !== "cancelled")
            .map((a) => a.scheduledAt),
        };
      }),
    );
    return patients
      .filter((patient) => patient !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** Patient: the doctors on their care team. */
export const getMyDoctors = query({
  args: {},
  handler: async (ctx) => {
    const patient = await requireRole(ctx, ["patient"]);
    const assignments = await ctx.db
      .query("doctorPatientAssignments")
      .withIndex("by_patientId", (q) => q.eq("patientId", patient._id))
      .take(100);
    const doctors = await Promise.all(
      assignments.map(async (assignment) => {
        const doctor = await ctx.db.get(assignment.doctorId);
        if (!doctor) {
          return null;
        }
        const profile = await getDoctorProfile(ctx, doctor._id);
        return {
          _id: doctor._id,
          name: doctor.name ?? "Doctor",
          isActive: doctor.isActive,
          specialty: profile?.specialty ?? null,
          phone: profile?.phone ?? null,
          availability: profile?.availability ?? null,
          assignedAt: assignment.assignedAt,
        };
      }),
    );
    return doctors.filter((doctor) => doctor !== null);
  },
});

/**
 * One-off: creates assignments for doctor-patient pairs that already share a
 * non-cancelled appointment, so existing care relationships keep working.
 *   npx convex run assignments:backfillFromAppointments
 */
export const backfillFromAppointments = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    let created = 0;
    for await (const appointment of ctx.db.query("appointments")) {
      if (appointment.status === "cancelled") {
        continue;
      }
      const existing = await ctx.db
        .query("doctorPatientAssignments")
        .withIndex("by_doctorId_and_patientId", (q) =>
          q.eq("doctorId", appointment.doctorId).eq("patientId", appointment.patientId),
        )
        .first();
      if (!existing) {
        await ctx.db.insert("doctorPatientAssignments", {
          doctorId: appointment.doctorId,
          patientId: appointment.patientId,
          assignedAt: appointment._creationTime,
        });
        created += 1;
      }
    }
    return created;
  },
});
