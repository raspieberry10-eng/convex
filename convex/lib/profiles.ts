import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export async function getDoctorProfile(
  ctx: QueryCtx | MutationCtx,
  doctorId: Id<"users">,
) {
  return await ctx.db
    .query("doctorProfiles")
    .withIndex("by_userId", (q) => q.eq("userId", doctorId))
    .unique();
}
