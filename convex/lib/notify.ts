import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type NotificationType =
  | "appointment"
  | "message"
  | "medical_record"
  | "prescription"
  | "account";

export async function notify(
  ctx: MutationCtx,
  userId: Id<"users">,
  notification: { type: NotificationType; title: string; body: string },
) {
  await ctx.db.insert("notifications", {
    userId,
    ...notification,
    isRead: false,
    createdAt: Date.now(),
  });
}
