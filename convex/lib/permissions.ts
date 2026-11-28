import { getAuthUserId } from "@convex-dev/auth/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type AppRole = "admin" | "doctor" | "patient";
type AuthContext = QueryCtx | MutationCtx;

export async function requireUser(ctx: AuthContext) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new Error("You must be signed in to do that.");
  }

  const user = await ctx.db.get(userId);
  if (!user || !user.isActive) {
    throw new Error("This account is unavailable.");
  }

  return user;
}

export async function requireRole(
  ctx: AuthContext,
  allowedRoles: readonly AppRole[],
) {
  const user = await requireUser(ctx);
  if (!allowedRoles.includes(user.role)) {
    throw new Error("You don't have permission to do that.");
  }

  return user;
}
