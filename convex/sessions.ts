import { v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { components } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  listSessionsWithDevices,
  revoke,
  revokeAllSessionsForUser,
} from "./lib/sessions";
import { requireRole, requireUser } from "./lib/permissions";
import { logAudit } from "./lib/audit";
import { notify } from "./lib/notify";
import {
  SESSION_INACTIVITY_SECONDS,
  SESSION_MAX_LIFETIME_SECONDS,
} from "./lib/sessionConfig";

const USER_AGENT_LIMIT = 400;

const policy = {
  inactivityMs: SESSION_INACTIVITY_SECONDS * 1000,
  maxLifetimeMs: SESSION_MAX_LIFETIME_SECONDS * 1000,
};

async function currentSessionId(ctx: QueryCtx | MutationCtx) {
  return (await ctx.auth.getUserIdentity())?.subject ?? null;
}

/**
 * Runs inside every sign-in and sign-up, in the same transaction. Throwing
 * here rejects the sign-in, so suspended accounts can't start a session.
 */
export const onSignIn = internalMutation({
  args: {
    method: v.object({ name: v.string(), profile: v.any() }),
    userId: v.id("users"),
  },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get(userId);
    if (!user) {
      throw new Error("Account not found.");
    }
    if (!user.isActive) {
      throw new Error("This account is suspended. Contact an administrator.");
    }
    await logAudit(ctx, user, {
      action: "session.signed_in",
      entityType: "session",
    });
    return null;
  },
});

/** The browser labels its session once after sign-in ("Chrome on Windows"). */
export const registerCurrentDevice = mutation({
  args: { userAgent: v.string() },
  returns: v.null(),
  handler: async (ctx, { userAgent }) => {
    const user = await requireUser(ctx);
    const sessionId = await currentSessionId(ctx);
    if (!sessionId) {
      return null;
    }
    const existing = await ctx.db
      .query("sessionDevices")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
      .first();
    if (existing) {
      return null;
    }
    await ctx.db.insert("sessionDevices", {
      sessionId,
      userId: user._id,
      userAgent: userAgent.slice(0, USER_AGENT_LIMIT),
      createdAt: Date.now(),
    });
    return null;
  },
});

/**
 * The signed-in user's sessions. Expired ones are included (the query can't
 * read the clock); the client hides them using `policy`.
 */
export const getMySessions = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const current = await currentSessionId(ctx);
    const sessions = await listSessionsWithDevices(ctx, user._id);
    return {
      policy,
      sessions: sessions.map((session) => ({
        ...session,
        isCurrent: session.sessionId === current,
      })),
    };
  },
});

async function requirePassword(
  ctx: MutationCtx,
  user: Doc<"users">,
  password: string,
) {
  // Re-checking the password stops someone holding a stolen session from
  // kicking the real owner off their other devices.
  const result = await ctx.runMutation(components.authPassword.public.verifyPassword, {
    userId: user._id,
    password,
  });
  if (!result.success) {
    throw new Error(
      result.userError.error === "RATE_LIMITED"
        ? "Too many attempts. Please wait and try again."
        : "Your password is incorrect.",
    );
  }
}

/** Sign out one of your other devices, or all of them (`sessionId` omitted). */
export const revokeMyOtherSessions = mutation({
  args: { password: v.string(), sessionId: v.optional(v.string()) },
  returns: v.number(),
  handler: async (ctx, { password, sessionId }) => {
    const user = await requireUser(ctx);
    await requirePassword(ctx, user, password);
    const current = await currentSessionId(ctx);
    const sessions = await ctx.runQuery(components.auth.public.listSessions, {
      userId: user._id,
    });
    const targets = sessions
      .map((session) => session.sessionId)
      .filter((id) => id !== current && (!sessionId || id === sessionId));
    if (sessionId && targets.length === 0) {
      throw new Error("That session is no longer active.");
    }
    const revoked = await revoke(ctx, targets);
    await logAudit(ctx, user, {
      action: sessionId ? "session.revoked_one" : "session.revoked_others",
      entityType: "session",
      details: `${revoked.length} session(s) signed out by the user`,
    });
    return revoked.length;
  },
});

/** Admin: a user's sessions, for the People screen. */
export const getUserSessions = query({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    await requireRole(ctx, ["admin"]);
    return {
      policy,
      sessions: await listSessionsWithDevices(ctx, userId),
    };
  },
});

/** Admin: sign a user out everywhere (lost device, suspected compromise). */
export const revokeUserSessions = mutation({
  args: { userId: v.id("users") },
  returns: v.number(),
  handler: async (ctx, { userId }) => {
    const admin = await requireRole(ctx, ["admin"]);
    if (userId === admin._id) {
      throw new Error("Use your Profile page to manage your own sessions.");
    }
    const target = await ctx.db.get(userId);
    if (!target) {
      throw new Error("User not found.");
    }
    const revoked = await revokeAllSessionsForUser(ctx, userId);
    await logAudit(ctx, admin, {
      action: "session.revoked_by_admin",
      entityType: "session",
      entityId: userId,
      patientId: target.role === "patient" ? userId : undefined,
      details: `${revoked.length} session(s) signed out for ${target.name ?? "user"}`,
    });
    if (revoked.length > 0) {
      await notify(ctx, userId, {
        type: "account",
        title: "You were signed out",
        body: "An administrator signed you out of all devices. Sign in again to continue.",
      });
    }
    return revoked.length;
  },
});

/** Called by the browser just before it signs out an idle user. */
export const recordIdleSignOut = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    await logAudit(ctx, user, {
      action: "session.idle_timeout",
      entityType: "session",
      entityId: (await currentSessionId(ctx)) ?? undefined,
    });
    return null;
  },
});

/**
 * Cron: drop device labels older than the maximum session lifetime; their
 * sessions have certainly expired.
 */
export const purgeExpiredDevices = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const cutoff = Date.now() - policy.maxLifetimeMs;
    const stale = await ctx.db
      .query("sessionDevices")
      .withIndex("by_createdAt", (q) => q.lt("createdAt", cutoff))
      .take(500);
    for (const row of stale) {
      await ctx.db.delete(row._id);
    }
    return stale.length;
  },
});
