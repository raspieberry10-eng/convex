import { mutation, query, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { requireUser } from "./lib/permissions";
import type { Id } from "./_generated/dataModel";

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
      doctors: doctors
        .filter((doctor) => doctor.isActive)
        .map((doctor) => ({
          _id: doctor._id,
          name: doctor.name ?? "New doctor",
        })),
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

    return await ctx.db.insert("appointments", {
      patientId,
      doctorId: args.doctorId,
      scheduledAt: args.scheduledAt,
      reason: args.reason.trim(),
      status: "scheduled",
    });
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

    await ctx.db.patch(id, {
      patientId,
      doctorId,
      scheduledAt,
      reason: reason.trim(),
      status: updates.status,
    });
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
  },
});
