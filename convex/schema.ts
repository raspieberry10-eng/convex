import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const prescriptionStatus = v.union(
  v.literal("active"),
  v.literal("completed"),
  v.literal("discontinued"),
);

export const medicalRecordType = v.union(
  v.literal("visit_note"),
  v.literal("diagnosis"),
  v.literal("lab_result"),
  v.literal("immunization"),
  v.literal("procedure"),
);

export const notificationType = v.union(
  v.literal("appointment"),
  v.literal("message"),
  v.literal("medical_record"),
  v.literal("prescription"),
  v.literal("account"),
);

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    username: v.optional(v.string()),
    image: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    role: v.union(
      v.literal("patient"),
      v.literal("doctor"),
      v.literal("admin"),
    ),
    isActive: v.boolean(),
  })
    .index("by_role", ["role"])
    .index("by_email", ["email"]),

  // Role-specific profile details live in their own tables so the auth-owned
  // users document stays small.
  patientProfiles: defineTable({
    userId: v.id("users"),
    dateOfBirth: v.optional(v.string()),
    gender: v.optional(v.string()),
    phone: v.optional(v.string()),
    address: v.optional(v.string()),
    bloodType: v.optional(v.string()),
    allergies: v.optional(v.string()),
    chronicConditions: v.optional(v.string()),
    emergencyContactName: v.optional(v.string()),
    emergencyContactPhone: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),
  doctorProfiles: defineTable({
    userId: v.id("users"),
    specialty: v.optional(v.string()),
    licenseNumber: v.optional(v.string()),
    phone: v.optional(v.string()),
    bio: v.optional(v.string()),
    availability: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  // A patient's assigned doctor(s). An assignment, like a shared appointment,
  // puts the doctor on the patient's care team.
  doctorPatientAssignments: defineTable({
    doctorId: v.id("users"),
    patientId: v.id("users"),
    assignedAt: v.number(),
  })
    .index("by_doctorId_and_patientId", ["doctorId", "patientId"])
    .index("by_patientId", ["patientId"]),

  appointments: defineTable({
    patientId: v.id("users"),
    doctorId: v.id("users"),
    scheduledAt: v.number(),
    reason: v.string(),
    status: v.union(
      v.literal("scheduled"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
    reminderSentAt: v.optional(v.number()),
  })
    .index("by_scheduledAt", ["scheduledAt"])
    .index("by_doctorId_and_scheduledAt", ["doctorId", "scheduledAt"])
    .index("by_doctorId_and_patientId", ["doctorId", "patientId"])
    .index("by_patientId", ["patientId"])
    .index("by_patientId_and_scheduledAt", ["patientId", "scheduledAt"]),

  medicalRecords: defineTable({
    patientId: v.id("users"),
    doctorId: v.id("users"),
    appointmentId: v.optional(v.id("appointments")),
    recordType: medicalRecordType,
    title: v.string(),
    diagnosis: v.optional(v.string()),
    notes: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patientId_and_createdAt", ["patientId", "createdAt"])
    .index("by_doctorId_and_createdAt", ["doctorId", "createdAt"]),

  prescriptions: defineTable({
    patientId: v.id("users"),
    doctorId: v.id("users"),
    medicalRecordId: v.optional(v.id("medicalRecords")),
    medication: v.string(),
    dosage: v.string(),
    frequency: v.string(),
    durationDays: v.optional(v.number()),
    instructions: v.optional(v.string()),
    status: prescriptionStatus,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patientId_and_createdAt", ["patientId", "createdAt"])
    .index("by_doctorId_and_createdAt", ["doctorId", "createdAt"]),

  messages: defineTable({
    senderId: v.id("users"),
    recipientId: v.id("users"),
    body: v.string(),
    createdAt: v.number(),
  })
    .index("by_senderId_and_createdAt", ["senderId", "createdAt"])
    .index("by_recipientId_and_createdAt", ["recipientId", "createdAt"])
    .index("by_createdAt", ["createdAt"]),

  notifications: defineTable({
    userId: v.id("users"),
    type: notificationType,
    title: v.string(),
    body: v.string(),
    isRead: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_userId_and_createdAt", ["userId", "createdAt"])
    .index("by_userId_and_isRead_and_createdAt", [
      "userId",
      "isRead",
      "createdAt",
    ]),

  // Append-only: no public function updates or deletes audit entries.
  auditLogs: defineTable({
    actorId: v.optional(v.id("users")),
    actorRole: v.optional(v.string()),
    action: v.string(),
    entityType: v.string(),
    entityId: v.optional(v.string()),
    patientId: v.optional(v.id("users")),
    details: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_entityType_and_createdAt", ["entityType", "createdAt"])
    .index("by_actorId_and_createdAt", ["actorId", "createdAt"])
    .index("by_patientId_and_createdAt", ["patientId", "createdAt"]),

  // Which browser/device each auth session belongs to. The auth component owns
  // the sessions themselves; this only adds a human-readable label.
  sessionDevices: defineTable({
    sessionId: v.string(),
    userId: v.id("users"),
    userAgent: v.string(),
    createdAt: v.number(),
  })
    .index("by_sessionId", ["sessionId"])
    .index("by_userId", ["userId"])
    .index("by_createdAt", ["createdAt"]),

  appSettings: defineTable({
    key: v.literal("adminBootstrap"),
    claimedBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_key", ["key"]),
});
