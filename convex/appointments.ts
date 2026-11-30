import { mutation, query, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { requireUser } from "./lib/permissions";
import { logAudit } from "./lib/audit";
import { notify } from "./lib/notify";
import { getDoctorProfile } from "./lib/profiles";
import { ensureAssignment } from "./lib/careTeam";
import type { Doc, Id } from "./_generated/dataModel";

const appointmentStatus = v.union(
  v.literal("scheduled"),
  v.literal("completed"),
  v.literal("cancelled"),
);
const appointmentDurationMs = 30 * 60 * 1000;

async function assertActiveRole(
  ctx: MutationCtx,
  userId: Id<"users">,
  role: "patient" | "doctor",
) {
  const user = await ctx.db.get(userId);
  if (!user || !user.isActive || user.role !== role) {
    throw new Error(`Choose an active ${role}.`);
  }
  return user;
}

async function assertNoOverlappingAppointments(
  ctx: MutationCtx,
  patientId: Id<"users">,
  doctorId: Id<"users">,
  scheduledAt: number,
  excludeId?: Id<"appointments">,
) {
  const doctorAppointments = await ctx.db
    .query("appointments")
    .withIndex("by_doctorId_and_scheduledAt", (q) =>
      q
        .eq("doctorId", doctorId)
        .gt("scheduledAt", scheduledAt - appointmentDurationMs)
        .lt("scheduledAt", scheduledAt + appointmentDurationMs),
    )
    .take(100);
  if (
    doctorAppointments.some(
      (appointment) =>
        appointment._id !== excludeId && appointment.status === "scheduled",
    )
  ) {
    throw new Error("This doctor already has an overlapping appointment.");
  }

  const patientAppointments = await ctx.db
    .query("appointments")
    .withIndex("by_patientId_and_scheduledAt", (q) =>
      q
        .eq("patientId", patientId)
        .gt("scheduledAt", scheduledAt - appointmentDurationMs)
        .lt("scheduledAt", scheduledAt + appointmentDurationMs),
    )
    .take(100);
  if (
    patientAppointments.some(
      (appointment) =>
        appointment._id !== excludeId && appointment.status === "scheduled",
    )
  ) {
    throw new Error("This patient already has an overlapping appointment.");
  }
}

function assertScheduledAt(scheduledAt: number) {
  if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) {
    throw new Error("Choose a future appointment time.");
  }
}

function assertReason(reason: string) {
  if (!reason.trim()) {
    throw new Error("Enter a reason for the visit.");
  }
}

function formatWhen(timestamp: number) {
  return new Date(timestamp).toUTCString();
}

/** Notifies every party to an appointment except the person who acted. */
async function notifyParties(
  ctx: MutationCtx,
  actor: Doc<"users">,
  appointment: { patientId: Id<"users">; doctorId: Id<"users"> },
  title: string,
  body: string,
) {
  for (const userId of [appointment.patientId, appointment.doctorId]) {
    if (userId !== actor._id) {
      await notify(ctx, userId, { type: "appointment", title, body });
    }
  }
}

export const getBookingOptions = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (user.role === "doctor") {
      return { patients: [], doctors: [] };
    }

    const doctors = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "doctor"))
      .take(100);
    const patients =
      user.role === "admin"
        ? await ctx.db
            .query("users")
            .withIndex("by_role", (q) => q.eq("role", "patient"))
            .take(100)
        : [user];

    return {
      patients: patients
        .filter((patient) => patient.isActive)
        .map((patient) => ({
          _id: patient._id,
          name: patient.name ?? "New patient",
        })),
      doctors: await Promise.all(
        doctors
          .filter((doctor) => doctor.isActive)
          .map(async (doctor) => ({
            _id: doctor._id,
            name: doctor.name ?? "New doctor",
            specialty:
              (await getDoctorProfile(ctx, doctor._id))?.specialty ?? null,
          })),
      ),
    };
  },
});

export const getAppointments = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const appointments =
      user.role === "admin"
        ? await ctx.db
            .query("appointments")
            .withIndex("by_scheduledAt")
            .take(500)
        : user.role === "patient"
          ? await ctx.db
              .query("appointments")
              .withIndex("by_patientId_and_scheduledAt", (q) =>
                q.eq("patientId", user._id),
              )
              .take(200)
          : await ctx.db
              .query("appointments")
              .withIndex("by_doctorId_and_scheduledAt", (q) =>
                q.eq("doctorId", user._id),
              )
              .take(200);

    return await Promise.all(
      appointments.map(async (appointment) => {
        const [patient, doctor] = await Promise.all([
          ctx.db.get(appointment.patientId),
          ctx.db.get(appointment.doctorId),
        ]);
        return {
          ...appointment,
          patientName: patient?.name ?? "Unknown patient",
          doctorName: doctor?.name ?? "Unknown doctor",
        };
      }),
    );
  },
});

export const createAppointment = mutation({
  args: {
    patientId: v.optional(v.id("users")),
    doctorId: v.id("users"),
    scheduledAt: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (user.role === "doctor") {
      throw new Error("Doctors can't book appointments.");
    }
    const patientId = user.role === "patient" ? user._id : args.patientId;
    if (!patientId) {
      throw new Error("Choose a patient.");
    }

    await assertActiveRole(ctx, patientId, "patient");
    await assertActiveRole(ctx, args.doctorId, "doctor");
    assertScheduledAt(args.scheduledAt);
    assertReason(args.reason);
    await assertNoOverlappingAppointments(
      ctx,
      patientId,
      args.doctorId,
      args.scheduledAt,
    );

    const appointmentId = await ctx.db.insert("appointments", {
      patientId,
      doctorId: args.doctorId,
      scheduledAt: args.scheduledAt,
      reason: args.reason.trim(),
      status: "scheduled",
    });
    // Booking a doctor puts them on the patient's care team.
    await ensureAssignment(ctx, user, args.doctorId, patientId, "appointment");

    await logAudit(ctx, user, {
      action: "appointment.created",
      entityType: "appointment",
      entityId: appointmentId,
      patientId,
      details: `Doctor ${args.doctorId} at ${formatWhen(args.scheduledAt)}`,
    });
    await notifyParties(
      ctx,
      user,
      { patientId, doctorId: args.doctorId },
      "New appointment",
      `A visit was booked for ${formatWhen(args.scheduledAt)}.`,
    );
    return appointmentId;
  },
});

export const updateAppointment = mutation({
  args: {
    id: v.id("appointments"),
    patientId: v.optional(v.id("users")),
    doctorId: v.optional(v.id("users")),
    scheduledAt: v.optional(v.number()),
    reason: v.optional(v.string()),
    status: v.optional(appointmentStatus),
  },
  handler: async (ctx, { id, ...updates }) => {
    const user = await requireUser(ctx);
    const appointment = await ctx.db.get(id);
    if (!appointment) {
      throw new Error("Appointment not found.");
    }
    if (!updates.status) {
      throw new Error("Choose an appointment status.");
    }

    if (user.role === "doctor") {
      if (appointment.doctorId !== user._id) {
        throw new Error("You can only manage your own appointments.");
      }
      if (appointment.status !== "scheduled") {
        throw new Error("Only scheduled appointments can be changed.");
      }
      if (updates.status !== "completed" && updates.status !== "cancelled") {
        throw new Error("Doctors can complete or cancel their appointments.");
      }
      if (
        updates.status === "completed" &&
        appointment.scheduledAt > Date.now()
      ) {
        throw new Error(
          "An appointment can't be completed before its scheduled time.",
        );
      }
      await ctx.db.patch(id, { status: updates.status });
      await logAudit(ctx, user, {
        action: `appointment.${updates.status}`,
        entityType: "appointment",
        entityId: id,
        patientId: appointment.patientId,
      });
      await notifyParties(
        ctx,
        user,
        appointment,
        `Appointment ${updates.status}`,
        `Your visit on ${formatWhen(appointment.scheduledAt)} was marked ${updates.status} by Dr. ${user.name ?? "your doctor"}.`,
      );
      return;
    }

    if (user.role === "patient") {
      if (appointment.patientId !== user._id) {
        throw new Error("You can only manage your own appointments.");
      }
      if (appointment.status === "completed") {
        throw new Error("Completed appointments can't be changed by patients.");
      }
      if (updates.patientId && updates.patientId !== user._id) {
        throw new Error("You can't change the patient on an appointment.");
      }
      if (updates.status !== "scheduled" && updates.status !== "cancelled") {
        throw new Error("Patients can schedule or cancel their appointments.");
      }
    }

    const patientId =
      user.role === "admin"
        ? (updates.patientId ?? appointment.patientId)
        : user._id;
    const doctorId = updates.doctorId ?? appointment.doctorId;
    const scheduledAt = updates.scheduledAt ?? appointment.scheduledAt;
    const reason = updates.reason ?? appointment.reason;
    if (!patientId) {
      throw new Error("Choose a patient.");
    }

    if (updates.status === "scheduled") {
      await assertActiveRole(ctx, patientId, "patient");
      await assertActiveRole(ctx, doctorId, "doctor");
    } else {
      const [patient, doctor] = await Promise.all([
        ctx.db.get(patientId),
        ctx.db.get(doctorId),
      ]);
      if (!patient || patient.role !== "patient") {
        throw new Error("Choose a patient.");
      }
      if (!doctor || doctor.role !== "doctor") {
        throw new Error("Choose a doctor.");
      }
    }
    if (updates.status === "scheduled") {
      assertScheduledAt(scheduledAt);
      await assertNoOverlappingAppointments(
        ctx,
        patientId,
        doctorId,
        scheduledAt,
        id,
      );
    }
    if (updates.status === "completed" && scheduledAt > Date.now()) {
      throw new Error(
        "An appointment can't be completed before its scheduled time.",
      );
    }
    assertReason(reason);

    const rescheduled =
      scheduledAt !== appointment.scheduledAt ||
      doctorId !== appointment.doctorId ||
      patientId !== appointment.patientId;
    await ctx.db.patch(id, {
      patientId,
      doctorId,
      scheduledAt,
      reason: reason.trim(),
      status: updates.status,
      // A moved appointment needs a fresh reminder.
      ...(rescheduled ? { reminderSentAt: undefined } : {}),
    });
    if (updates.status === "scheduled") {
      await ensureAssignment(ctx, user, doctorId, patientId, "appointment");
    }

    const statusChanged = updates.status !== appointment.status;
    await logAudit(ctx, user, {
      action: statusChanged
        ? `appointment.${updates.status}`
        : "appointment.updated",
      entityType: "appointment",
      entityId: id,
      patientId,
      details: rescheduled
        ? `Now doctor ${doctorId} at ${formatWhen(scheduledAt)}`
        : undefined,
    });
    const parties = new Set([
      appointment.patientId,
      appointment.doctorId,
      patientId,
      doctorId,
    ]);
    for (const partyId of parties) {
      if (partyId !== user._id) {
        await notify(ctx, partyId, {
          type: "appointment",
          title: statusChanged
            ? `Appointment ${updates.status}`
            : "Appointment updated",
          body: statusChanged
            ? `The visit on ${formatWhen(scheduledAt)} is now ${updates.status}.`
            : `A visit was changed and is now at ${formatWhen(scheduledAt)}.`,
        });
      }
    }
  },
});

export const deleteAppointment = mutation({
  args: {
    id: v.id("appointments"),
  },
  handler: async (ctx, { id }) => {
    const user = await requireUser(ctx);
    const appointment = await ctx.db.get(id);
    if (!appointment) {
      throw new Error("Appointment not found.");
    }
    if (
      user.role !== "admin" &&
      (user.role !== "patient" ||
        appointment.patientId !== user._id ||
        appointment.status !== "scheduled")
    ) {
      throw new Error(
        "Only admins or the patient who booked a scheduled appointment can delete it.",
      );
    }
    await ctx.db.delete(id);
    await logAudit(ctx, user, {
      action: "appointment.deleted",
      entityType: "appointment",
      entityId: id,
      patientId: appointment.patientId,
      details: `Was ${appointment.status}, doctor ${appointment.doctorId} at ${formatWhen(appointment.scheduledAt)}`,
    });
    if (appointment.status === "scheduled") {
      await notifyParties(
        ctx,
        user,
        appointment,
        "Appointment removed",
        `The visit on ${formatWhen(appointment.scheduledAt)} was removed.`,
      );
    }
  },
});
