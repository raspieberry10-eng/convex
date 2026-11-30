import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { prescriptionStatus } from "./schema";
import { requireRole, requireUser } from "./lib/permissions";
import {
  canViewPatientClinicalData,
  hasCareRelationship,
  requireActivePatient,
} from "./lib/careTeam";
import { logAudit } from "./lib/audit";
import { notify } from "./lib/notify";

const FIELD_LIMIT = 200;
const INSTRUCTIONS_LIMIT = 2_000;

function requiredField(label: string, value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > FIELD_LIMIT) {
    throw new Error(`Enter ${label} (up to ${FIELD_LIMIT} characters).`);
  }
  return trimmed;
}

export const getPatientPrescriptions = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const viewer = await requireUser(ctx);
    if (!(await canViewPatientClinicalData(ctx, viewer, patientId))) {
      throw new Error("You don't have access to this patient's prescriptions.");
    }

    const prescriptions = await ctx.db
      .query("prescriptions")
      .withIndex("by_patientId_and_createdAt", (q) =>
        q.eq("patientId", patientId),
      )
      .order("desc")
      .take(200);

    return await Promise.all(
      prescriptions.map(async (prescription) => {
        const doctor = await ctx.db.get(prescription.doctorId);
        return {
          ...prescription,
          doctorName: doctor?.name ?? "Unknown doctor",
          canManage: viewer._id === prescription.doctorId,
        };
      }),
    );
  },
});

export const createPrescription = mutation({
  args: {
    patientId: v.id("users"),
    medicalRecordId: v.optional(v.id("medicalRecords")),
    medication: v.string(),
    dosage: v.string(),
    frequency: v.string(),
    durationDays: v.optional(v.number()),
    instructions: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const doctor = await requireRole(ctx, ["doctor"]);
    const patient = await requireActivePatient(ctx, args.patientId);
    if (!patient.isActive) {
      throw new Error("This patient's account is suspended.");
    }
    if (!(await hasCareRelationship(ctx, doctor._id, args.patientId))) {
      throw new Error(
        "You can only prescribe for patients you have an appointment with.",
      );
    }
    if (args.medicalRecordId) {
      const record = await ctx.db.get(args.medicalRecordId);
      if (!record || record.patientId !== args.patientId) {
        throw new Error("That medical record doesn't belong to this patient.");
      }
    }
    if (
      args.durationDays !== undefined &&
      (!Number.isInteger(args.durationDays) ||
        args.durationDays < 1 ||
        args.durationDays > 365)
    ) {
      throw new Error("Duration must be a whole number of days from 1 to 365.");
    }
    const instructions = args.instructions?.trim() || undefined;
    if (instructions && instructions.length > INSTRUCTIONS_LIMIT) {
      throw new Error(
        `Instructions must be ${INSTRUCTIONS_LIMIT} characters or fewer.`,
      );
    }

    const medication = requiredField("a medication", args.medication);
    const now = Date.now();
    const prescriptionId = await ctx.db.insert("prescriptions", {
      patientId: args.patientId,
      doctorId: doctor._id,
      medicalRecordId: args.medicalRecordId,
      medication,
      dosage: requiredField("a dosage", args.dosage),
      frequency: requiredField("a frequency", args.frequency),
      durationDays: args.durationDays,
      instructions,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });

    await logAudit(ctx, doctor, {
      action: "prescription.created",
      entityType: "prescription",
      entityId: prescriptionId,
      patientId: args.patientId,
      details: `Medication: ${medication}`,
    });
    await notify(ctx, args.patientId, {
      type: "prescription",
      title: "New prescription",
      body: `Dr. ${doctor.name ?? "your doctor"} prescribed ${medication}.`,
    });
    return prescriptionId;
  },
});

export const updatePrescriptionStatus = mutation({
  args: {
    id: v.id("prescriptions"),
    status: prescriptionStatus,
  },
  handler: async (ctx, { id, status }) => {
    const doctor = await requireRole(ctx, ["doctor"]);
    const prescription = await ctx.db.get(id);
    if (!prescription) {
      throw new Error("Prescription not found.");
    }
    if (prescription.doctorId !== doctor._id) {
      throw new Error("Only the prescribing doctor can change this prescription.");
    }
    if (prescription.status !== "active") {
      throw new Error("Only active prescriptions can be changed.");
    }
    if (status === "active") {
      throw new Error("This prescription is already active.");
    }

    await ctx.db.patch(id, { status, updatedAt: Date.now() });
    await logAudit(ctx, doctor, {
      action: `prescription.${status}`,
      entityType: "prescription",
      entityId: id,
      patientId: prescription.patientId,
      details: `Medication: ${prescription.medication}`,
    });
    await notify(ctx, prescription.patientId, {
      type: "prescription",
      title:
        status === "discontinued"
          ? "Prescription discontinued"
          : "Prescription completed",
      body: `${prescription.medication} was marked ${status} by Dr. ${doctor.name ?? "your doctor"}.`,
    });
  },
});
