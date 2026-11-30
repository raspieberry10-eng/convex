import { v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUser } from "./lib/permissions";
import { canViewPatientClinicalData } from "./lib/careTeam";
import { logAudit } from "./lib/audit";
import { getDoctorProfile } from "./lib/profiles";

const FIELD_LIMIT = 500;

const patientProfileFields = {
  dateOfBirth: v.optional(v.string()),
  gender: v.optional(v.string()),
  phone: v.optional(v.string()),
  address: v.optional(v.string()),
  bloodType: v.optional(v.string()),
  allergies: v.optional(v.string()),
  chronicConditions: v.optional(v.string()),
  emergencyContactName: v.optional(v.string()),
  emergencyContactPhone: v.optional(v.string()),
};

const doctorProfileFields = {
  specialty: v.optional(v.string()),
  licenseNumber: v.optional(v.string()),
  phone: v.optional(v.string()),
  bio: v.optional(v.string()),
  availability: v.optional(v.string()),
};

/** Trims every field, drops empty ones, and enforces a length limit. */
function cleanFields<T extends Record<string, string | undefined>>(fields: T) {
  const cleaned: Partial<Record<keyof T, string>> = {};
  for (const [key, value] of Object.entries(fields)) {
    const trimmed = value?.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.length > FIELD_LIMIT) {
      throw new Error(`Each profile field must be ${FIELD_LIMIT} characters or fewer.`);
    }
    cleaned[key as keyof T] = trimmed;
  }
  return cleaned;
}

/** The user themselves, or an admin, may edit a profile. */
async function requireProfileEditor(
  ctx: MutationCtx,
  userId: Id<"users">,
  role: "patient" | "doctor",
) {
  const editor = await requireUser(ctx);
  if (editor._id !== userId && editor.role !== "admin") {
    throw new Error("You can only edit your own profile.");
  }
  const target = await ctx.db.get(userId);
  if (!target || target.role !== role) {
    throw new Error(`This account is not a ${role}.`);
  }
  return { editor, target };
}

export const getProfile = query({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const viewer = await requireUser(ctx);
    const target = await ctx.db.get(userId);
    if (!target) {
      return null;
    }

    const base = {
      _id: target._id,
      name: target.name ?? null,
      email: target.email ?? null,
      role: target.role,
    };

    if (target.role === "doctor") {
      // Doctor profiles are a public directory for signed-in users, except the
      // license number, which only the doctor and admins see.
      const profile = await getDoctorProfile(ctx, target._id);
      const canSeePrivate = viewer._id === target._id || viewer.role === "admin";
      return {
        ...base,
        doctorProfile: profile
          ? {
              specialty: profile.specialty ?? null,
              phone: profile.phone ?? null,
              bio: profile.bio ?? null,
              availability: profile.availability ?? null,
              licenseNumber: canSeePrivate ? (profile.licenseNumber ?? null) : null,
            }
          : null,
        patientProfile: null,
      };
    }

    if (target.role === "patient") {
      // Admins can manage patient contact/demographics; clinical viewers are
      // the patient and doctors on their care team.
      const allowed =
        viewer.role === "admin" ||
        (await canViewPatientClinicalData(ctx, viewer, target._id));
      if (!allowed) {
        throw new Error("You don't have access to this patient's profile.");
      }
      const profile = await ctx.db
        .query("patientProfiles")
        .withIndex("by_userId", (q) => q.eq("userId", target._id))
        .unique();
      return {
        ...base,
        patientProfile: profile ? stripSystemFields(profile) : null,
        doctorProfile: null,
      };
    }

    if (viewer._id !== target._id && viewer.role !== "admin") {
      throw new Error("You don't have access to this profile.");
    }
    return { ...base, patientProfile: null, doctorProfile: null };
  },
});

function stripSystemFields(profile: Doc<"patientProfiles">) {
  const { _id, _creationTime, userId, updatedAt, ...fields } = profile;
  void _id;
  void _creationTime;
  void userId;
  void updatedAt;
  return fields;
}

export const getDoctorDirectory = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    const doctors = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "doctor"))
      .take(200);
    const active = doctors.filter((doctor) => doctor.isActive);
    return await Promise.all(
      active.map(async (doctor) => {
        const profile = await getDoctorProfile(ctx, doctor._id);
        return {
          _id: doctor._id,
          name: doctor.name ?? "New doctor",
          specialty: profile?.specialty ?? null,
          availability: profile?.availability ?? null,
          bio: profile?.bio ?? null,
        };
      }),
    );
  },
});

export const savePatientProfile = mutation({
  args: { userId: v.id("users"), ...patientProfileFields },
  handler: async (ctx, { userId, ...fields }) => {
    const { editor } = await requireProfileEditor(ctx, userId, "patient");
    const cleaned = cleanFields(fields);
    if (cleaned.dateOfBirth && Number.isNaN(Date.parse(cleaned.dateOfBirth))) {
      throw new Error("Enter a valid date of birth.");
    }

    const existing = await ctx.db
      .query("patientProfiles")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .unique();
    const document = { userId, ...cleaned, updatedAt: Date.now() };
    let profileId: Id<"patientProfiles">;
    if (existing) {
      await ctx.db.replace(existing._id, document);
      profileId = existing._id;
    } else {
      profileId = await ctx.db.insert("patientProfiles", document);
    }

    await logAudit(ctx, editor, {
      action: existing ? "patient_profile.updated" : "patient_profile.created",
      entityType: "patient_profile",
      entityId: profileId,
      patientId: userId,
      details: `Fields set: ${Object.keys(cleaned).join(", ") || "none"}`,
    });
  },
});

export const saveDoctorProfile = mutation({
  args: { userId: v.id("users"), ...doctorProfileFields },
  handler: async (ctx, { userId, ...fields }) => {
    const { editor } = await requireProfileEditor(ctx, userId, "doctor");
    const cleaned = cleanFields(fields);

    const existing = await getDoctorProfile(ctx, userId);
    const document = { userId, ...cleaned, updatedAt: Date.now() };
    let profileId: Id<"doctorProfiles">;
    if (existing) {
      await ctx.db.replace(existing._id, document);
      profileId = existing._id;
    } else {
      profileId = await ctx.db.insert("doctorProfiles", document);
    }

    await logAudit(ctx, editor, {
      action: existing ? "doctor_profile.updated" : "doctor_profile.created",
      entityType: "doctor_profile",
      entityId: profileId,
      details: `Doctor ${userId}; fields set: ${Object.keys(cleaned).join(", ") || "none"}`,
    });
  },
});
