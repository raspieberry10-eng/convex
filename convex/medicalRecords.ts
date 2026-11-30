import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { medicalRecordType } from "./schema";
import { requireRole, requireUser } from "./lib/permissions";
import {
  canViewPatientClinicalData,
  hasCareRelationship,
  requireActivePatient,
} from "./lib/careTeam";
import { logAudit } from "./lib/audit";
import { notify } from "./lib/notify";

const TITLE_LIMIT = 200;
const TEXT_LIMIT = 10_000;

function cleanRecordText(args: {
  title: string;
  diagnosis?: string;
  notes: string;
}) {
  const title = args.title.trim();
  const diagnosis = args.diagnosis?.trim() || undefined;
  const notes = args.notes.trim();
  if (!title || title.length > TITLE_LIMIT) {
    throw new Error(`Enter a title of up to ${TITLE_LIMIT} characters.`);
  }
  if (!notes || notes.length > TEXT_LIMIT) {
    throw new Error(`Enter clinical notes of up to ${TEXT_LIMIT} characters.`);
  }
  if (diagnosis && diagnosis.length > TEXT_LIMIT) {
    throw new Error(`Diagnosis must be ${TEXT_LIMIT} characters or fewer.`);
  }
  return { title, diagnosis, notes };
}

/** Patients a doctor has a care relationship with, for the chart picker. */
export const getMyPatients = query({
  args: {},
  handler: async (ctx) => {
    const doctor = await requireRole(ctx, ["doctor"]);
    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_doctorId_and_scheduledAt", (q) =>
        q.eq("doctorId", doctor._id),
      )
      .order("desc")
      .take(500);

    const assignments = await ctx.db
      .query("doctorPatientAssignments")
      .withIndex("by_doctorId_and_patientId", (q) =>
        q.eq("doctorId", doctor._id),
      )
      .take(500);

    const patientIds = new Set<Id<"users">>(
      assignments.map((assignment) => assignment.patientId),
    );
    for (const appointment of appointments) {
      if (appointment.status !== "cancelled") {
        patientIds.add(appointment.patientId);
      }
    }

    const patients = await Promise.all(
      [...patientIds].map((id) => ctx.db.get(id)),
    );
    return patients
      .filter((patient) => patient !== null)
      .map((patient) => ({
        _id: patient._id,
        name: patient.name ?? "Profile not completed",
        isActive: patient.isActive,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const getPatientRecords = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const viewer = await requireUser(ctx);
    if (!(await canViewPatientClinicalData(ctx, viewer, patientId))) {
      throw new Error("You don't have access to this patient's records.");
    }

    const records = await ctx.db
      .query("medicalRecords")
      .withIndex("by_patientId_and_createdAt", (q) =>
        q.eq("patientId", patientId),
      )
      .order("desc")
      .take(200);

    return await Promise.all(
      records.map(async (record) => {
        const doctor = await ctx.db.get(record.doctorId);
        return {
          ...record,
          doctorName: doctor?.name ?? "Unknown doctor",
          canEdit: viewer._id === record.doctorId,
        };
      }),
    );
  },
});

/** Appointments a doctor can attach a new record to. */
export const getLinkableAppointments = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const doctor = await requireRole(ctx, ["doctor"]);
    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_doctorId_and_patientId", (q) =>
        q.eq("doctorId", doctor._id).eq("patientId", patientId),
      )
      .take(100);
    return appointments
      .filter((appointment) => appointment.status !== "cancelled")
      .sort((a, b) => b.scheduledAt - a.scheduledAt)
      .map((appointment) => ({
        _id: appointment._id,
        scheduledAt: appointment.scheduledAt,
        reason: appointment.reason,
        status: appointment.status,
      }));
  },
});

export const createRecord = mutation({
  args: {
    patientId: v.id("users"),
    appointmentId: v.optional(v.id("appointments")),
    recordType: medicalRecordType,
    title: v.string(),
    diagnosis: v.optional(v.string()),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    const doctor = await requireRole(ctx, ["doctor"]);
    await requireActivePatient(ctx, args.patientId);
    if (!(await hasCareRelationship(ctx, doctor._id, args.patientId))) {
      throw new Error(
        "You can only add records for patients on your care team.",
      );
    }
    if (args.appointmentId) {
      const appointment = await ctx.db.get(args.appointmentId);
      if (
        !appointment ||
        appointment.doctorId !== doctor._id ||
        appointment.patientId !== args.patientId
      ) {
        throw new Error("That appointment doesn't belong to this patient.");
      }
    }

    const text = cleanRecordText(args);
    const now = Date.now();
    const recordId = await ctx.db.insert("medicalRecords", {
      patientId: args.patientId,
      doctorId: doctor._id,
      appointmentId: args.appointmentId,
      recordType: args.recordType,
      ...text,
      createdAt: now,
      updatedAt: now,
    });

    await logAudit(ctx, doctor, {
      action: "medical_record.created",
      entityType: "medical_record",
      entityId: recordId,
      patientId: args.patientId,
      details: `Type: ${args.recordType}`,
    });
    await notify(ctx, args.patientId, {
      type: "medical_record",
      title: "New medical record",
      body: `Dr. ${doctor.name ?? "your doctor"} added "${text.title}" to your records.`,
    });
    return recordId;
  },
});

export const updateRecord = mutation({
  args: {
    id: v.id("medicalRecords"),
    recordType: medicalRecordType,
    title: v.string(),
    diagnosis: v.optional(v.string()),
    notes: v.string(),
  },
  handler: async (ctx, { id, ...args }) => {
    const doctor = await requireRole(ctx, ["doctor"]);
    const record = await ctx.db.get(id);
    if (!record) {
      throw new Error("Record not found.");
    }
    if (record.doctorId !== doctor._id) {
      throw new Error("Only the doctor who wrote a record can amend it.");
    }

    const text = cleanRecordText(args);
    await ctx.db.patch(id, {
      recordType: args.recordType,
      title: text.title,
      diagnosis: text.diagnosis,
      notes: text.notes,
      updatedAt: Date.now(),
    });

    await logAudit(ctx, doctor, {
      action: "medical_record.amended",
      entityType: "medical_record",
      entityId: id,
      patientId: record.patientId,
    });
    await notify(ctx, record.patientId, {
      type: "medical_record",
      title: "Medical record updated",
      body: `Dr. ${doctor.name ?? "your doctor"} updated "${text.title}".`,
    });
  },
});
