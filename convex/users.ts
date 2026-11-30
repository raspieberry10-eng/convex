import { getAuthUserId } from "@convex-dev/auth/server";
import { internalMutation, mutation, query } from "./_generated/server";
import { env } from "./_generated/server";
import { v } from "convex/values";
import { requireRole, requireUser } from "./lib/permissions";
import { logAudit } from "./lib/audit";
import { notify } from "./lib/notify";
import { components } from "./_generated/api";
import { revokeAllSessionsForUser } from "./lib/sessions";
import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";

const passwordErrorMessages: Record<string, string> = {
  PASSWORD_TOO_SHORT: `Temporary password must be at least ${DEFAULT_MIN_PASSWORD_LENGTH} characters.`,
  PASSWORD_TOO_LONG: "Temporary password is too long.",
  PASSWORD_HAS_SURROUNDING_WHITESPACE:
    "Temporary password can't start or end with a space.",
  PASSWORD_TOO_COMMON: "Choose a less common temporary password.",
};

const usernameErrorMessages: Record<string, string> = {
  USERNAME_TAKEN: "An account with that email already exists.",
  USERNAME_TOO_SHORT: "Email is too short.",
  USERNAME_TOO_LONG: "Email is too long.",
  USERNAME_HAS_SURROUNDING_WHITESPACE: "Email can't start or end with a space.",
  USERNAME_HAS_INVALID_CHARACTERS: "Email contains characters that aren't allowed.",
};

/**
 * Admin-only: registers a doctor or patient who can sign in immediately with
 * their email and the temporary password the admin chose. All writes happen
 * in one transaction, so a failure leaves no half-created account behind.
 */
export const createAccount = mutation({
  args: {
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("patient"), v.literal("doctor")),
    temporaryPassword: v.string(),
  },
  returns: v.id("users"),
  handler: async (ctx, args) => {
    const admin = await requireRole(ctx, ["admin"]);
    const name = args.name.trim();
    const email = args.email.trim().toLowerCase();
    if (!name || !email || !email.includes("@")) {
      throw new Error("Enter a name and a valid email.");
    }

    const existingUser = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    const existingLogin = await ctx.runQuery(
      components.authUsername.public.getUserIdByUsername,
      { username: email },
    );
    if (existingUser || existingLogin !== null) {
      throw new Error("An account with that email already exists.");
    }

    const userId = await ctx.db.insert("users", {
      name,
      email,
      role: args.role,
      isActive: true,
    });

    const usernameResult = await ctx.runMutation(
      components.authUsername.public.setUsername,
      { userId, username: email },
    );
    if (!usernameResult.success) {
      throw new Error(
        usernameErrorMessages[usernameResult.userError.error] ??
          "That email can't be used as a login.",
      );
    }
    const passwordResult = await ctx.runMutation(
      components.authPassword.public._internal_dangerous_setPassword,
      {
        userId,
        password: args.temporaryPassword,
        minimumLength: DEFAULT_MIN_PASSWORD_LENGTH,
      },
    );
    if (!passwordResult.success) {
      throw new Error(
        passwordErrorMessages[passwordResult.userError.error] ??
          "That temporary password can't be used.",
      );
    }

    await logAudit(ctx, admin, {
      action: "user.created_by_admin",
      entityType: "user",
      entityId: userId,
      patientId: args.role === "patient" ? userId : undefined,
      details: `Role: ${args.role}`,
    });
    await notify(ctx, userId, {
      type: "account",
      title: "Welcome to Careflow",
      body: "An administrator created your account. Please change your temporary password.",
    });
    return userId;
  },
});

const userRole = v.union(
  v.literal("patient"),
  v.literal("doctor"),
  v.literal("admin"),
);

export const createAuthUser = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {
      role: "patient",
      isActive: true,
    });
  },
});

export const currentUser = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return null;
    }

    return await ctx.db.get(userId);
  },
});

export const getBootstrapStatus = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const claim = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", "adminBootstrap"))
      .unique();
    return {
      available: claim === null && user.role !== "admin",
      configured: Boolean(env.ADMIN_BOOTSTRAP_TOKEN),
    };
  },
});

export const bootstrapAdmin = mutation({
  args: {
    token: v.string(),
  },
  handler: async (ctx, { token }) => {
    const user = await requireUser(ctx);
    const bootstrapToken = env.ADMIN_BOOTSTRAP_TOKEN;
    if (!bootstrapToken || token !== bootstrapToken) {
      throw new Error("The administrator setup code is invalid.");
    }

    const existingClaim = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", "adminBootstrap"))
      .unique();
    if (existingClaim) {
      throw new Error("The first administrator has already been set up.");
    }
    if (user.role === "admin") {
      throw new Error("This account is already an administrator.");
    }

    await ctx.db.patch(user._id, { role: "admin" });
    await ctx.db.insert("appSettings", {
      key: "adminBootstrap",
      claimedBy: user._id,
      createdAt: Date.now(),
    });
    await logAudit(ctx, user, {
      action: "user.bootstrap_admin",
      entityType: "user",
      entityId: user._id,
      details: "First administrator claimed with setup code",
    });
  },
});

export const setOwnProfile = mutation({
  args: {
    name: v.string(),
    email: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const name = args.name.trim();
    const email = args.email.trim().toLowerCase();
    if (!name || !email || !email.includes("@")) {
      throw new Error("Enter a name and a valid contact email.");
    }

    await ctx.db.patch(user._id, { name, email });
  },
});

export const getUsers = query({
  args: {},
  handler: async (ctx) => {
    await requireRole(ctx, ["admin"]);
    return await ctx.db.query("users").withIndex("by_role").take(200);
  },
});

export const updateUser = mutation({
  args: {
    id: v.id("users"),
    name: v.string(),
    email: v.string(),
    role: userRole,
    isActive: v.boolean(),
  },
  handler: async (ctx, { id, ...updates }) => {
    const admin = await requireRole(ctx, ["admin"]);
    const user = await ctx.db.get(id);
    if (!user) {
      throw new Error("User not found.");
    }
    if (id === admin._id && (!updates.isActive || updates.role !== "admin")) {
      throw new Error("You can't remove your own administrator access.");
    }

    if (user.role !== updates.role) {
      const patientAppointment = await ctx.db
        .query("appointments")
        .withIndex("by_patientId", (q) => q.eq("patientId", id))
        .first();
      const doctorAppointment = await ctx.db
        .query("appointments")
        .withIndex("by_doctorId_and_scheduledAt", (q) => q.eq("doctorId", id))
        .first();
      if (patientAppointment || doctorAppointment) {
        throw new Error(
          "Cannot change this user's role while they have appointments.",
        );
      }
    }

    if (
      user.role === "admin" &&
      user.isActive &&
      (!updates.isActive || updates.role !== "admin")
    ) {
      const admins = await ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", "admin"))
        .take(100);
      if (admins.filter((candidate) => candidate.isActive).length <= 1) {
        throw new Error("The last active administrator cannot be disabled.");
      }
    }

    const name = updates.name.trim();
    const email = updates.email.trim().toLowerCase();
    if (!name || !email || !email.includes("@")) {
      throw new Error("Enter a name and a valid contact email.");
    }
    await ctx.db.patch(id, { ...updates, name, email });

    // Suspension takes effect immediately on every device.
    let revokedSessions = 0;
    if (user.isActive && !updates.isActive) {
      revokedSessions = (await revokeAllSessionsForUser(ctx, id)).length;
    }

    const changes: string[] = [];
    if (user.role !== updates.role) {
      changes.push(`role ${user.role} → ${updates.role}`);
    }
    if (user.isActive !== updates.isActive) {
      changes.push(
        updates.isActive
          ? "access restored"
          : `access suspended; ${revokedSessions} session(s) signed out`,
      );
    }
    if (user.name !== name) {
      changes.push("name changed");
    }
    if (user.email !== email) {
      changes.push("email changed");
    }
    if (changes.length > 0) {
      await logAudit(ctx, admin, {
        action:
          user.isActive !== updates.isActive
            ? updates.isActive
              ? "user.reactivated"
              : "user.suspended"
            : user.role !== updates.role
              ? "user.role_changed"
              : "user.updated",
        entityType: "user",
        entityId: id,
        details: changes.join("; "),
      });
    }
    if (user.role !== updates.role && updates.isActive) {
      await notify(ctx, id, {
        type: "account",
        title: "Your access changed",
        body: `An administrator changed your role to ${updates.role}.`,
      });
    }
  },
});
