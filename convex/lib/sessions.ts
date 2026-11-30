import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { components } from "../_generated/api";

/** All of a user's sessions, newest first, with their device labels. */
export async function listSessionsWithDevices(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
) {
  const sessions = await ctx.runQuery(components.auth.public.listSessions, {
    userId,
  });
  return await Promise.all(
    sessions.map(async (session) => {
      const device = await ctx.db
        .query("sessionDevices")
        .withIndex("by_sessionId", (q) => q.eq("sessionId", session.sessionId))
        .first();
      return { ...session, userAgent: device?.userAgent ?? null };
    }),
  );
}

export async function revoke(ctx: MutationCtx, sessionIds: string[]) {
  if (sessionIds.length === 0) {
    return [];
  }
  const revoked = await ctx.runMutation(components.auth.public.revokeSessions, {
    sessionIds,
  });
  for (const sessionId of revoked) {
    const device = await ctx.db
      .query("sessionDevices")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
      .first();
    if (device) {
      await ctx.db.delete(device._id);
    }
  }
  return revoked;
}

/** Revokes every session a user has. Used by admins and on suspension. */
export async function revokeAllSessionsForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
) {
  const sessions = await ctx.runQuery(components.auth.public.listSessions, {
    userId,
  });
  return await revoke(
    ctx,
    sessions.map((session) => session.sessionId),
  );
}
