import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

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
  })
    .index("by_scheduledAt", ["scheduledAt"])
    .index("by_doctorId_and_scheduledAt", ["doctorId", "scheduledAt"])
    .index("by_patientId", ["patientId"])
    .index("by_patientId_and_scheduledAt", ["patientId", "scheduledAt"]),
  appSettings: defineTable({
    key: v.literal("adminBootstrap"),
    claimedBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_key", ["key"]),
});
