import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { mutation } from "./_generated/server";
import { getAuthUserId, setupConvexAuth } from "@convex-dev/auth/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";
import {
  SESSION_INACTIVITY_SECONDS,
  SESSION_MAX_LIFETIME_SECONDS,
} from "./lib/sessionConfig";
import { logAudit } from "./lib/audit";

const auth = setupConvexAuth({
  component: components.auth,
  refreshInactivityTimeoutSeconds: SESSION_INACTIVITY_SECONDS,
  sessionMaxLifetimeSeconds: SESSION_MAX_LIFETIME_SECONDS,
});

export const { refreshSession, isAuthenticated } = auth;

/**
 * Same as the library's sign-out, plus an audit entry and removal of the
 * session's device label. The client's sign-out calls this.
 */
export const signOut = mutation({
  args: { refreshToken: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const identity = await ctx.auth.getUserIdentity();
    if (userId) {
      const user = await ctx.db.get(userId);
      await logAudit(ctx, user, {
        action: "session.signed_out",
        entityType: "session",
        entityId: identity?.subject,
      });
    }
    if (identity?.subject) {
      const device = await ctx.db
        .query("sessionDevices")
        .withIndex("by_sessionId", (q) => q.eq("sessionId", identity.subject))
        .first();
      if (device) {
        await ctx.db.delete(device._id);
      }
    }
    await ctx.runMutation(components.auth.public.signOut, {
      refreshToken: args.refreshToken,
    });
    return null;
  },
});

export const {
  signUpWithUsernamePassword,
  signInWithUsernamePassword,
  changePassword,
} = setupUsernamePassword(auth, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({
  createUser: internal.users.createAuthUser,
  onSignIn: internal.sessions.onSignIn,
});
