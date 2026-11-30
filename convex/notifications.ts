import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { requireUser } from "./lib/permissions";
import { notify } from "./lib/notify";

const UNREAD_COUNT_CAP = 100;
const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;
const REMINDER_BATCH = 100;

export const getNotifications = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await ctx.db
      .query("notifications")
      .withIndex("by_userId_and_createdAt", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(100);
  },
});

/** Unread count for the header badge, capped so it stays a bounded read. */
export const getUnreadCount = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_userId_and_isRead_and_createdAt", (q) =>
        q.eq("userId", user._id).eq("isRead", false),
      )
      .take(UNREAD_COUNT_CAP);
    return unread.length;
  },
});

export const markRead = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const user = await requireUser(ctx);
    const notification = await ctx.db.get(id);
    if (!notification || notification.userId !== user._id) {
      throw new Error("Notification not found.");
    }
    if (!notification.isRead) {
      await ctx.db.patch(id, { isRead: true });
    }
  },
});

export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_userId_and_isRead_and_createdAt", (q) =>
        q.eq("userId", user._id).eq("isRead", false),
      )
      .take(500);
    for (const notification of unread) {
      await ctx.db.patch(notification._id, { isRead: true });
    }
    return unread.length;
  },
});

export const deleteNotification = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const user = await requireUser(ctx);
    const notification = await ctx.db.get(id);
    if (!notification || notification.userId !== user._id) {
      throw new Error("Notification not found.");
    }
    await ctx.db.delete(id);
  },
});

/**
 * Run by cron: reminds both parties about scheduled appointments in the next
 * 24 hours. `reminderSentAt` makes it idempotent; rescheduling clears it.
 */
export const sendAppointmentReminders = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let sent = 0;
    for await (const appointment of ctx.db
      .query("appointments")
      .withIndex("by_scheduledAt", (q) =>
        q.gt("scheduledAt", now).lte("scheduledAt", now + REMINDER_WINDOW_MS),
      )) {
      if (sent >= REMINDER_BATCH) {
        break;
      }
      if (appointment.status !== "scheduled" || appointment.reminderSentAt) {
        continue;
      }

      const [patient, doctor] = await Promise.all([
        ctx.db.get(appointment.patientId),
        ctx.db.get(appointment.doctorId),
      ]);
      const when = new Date(appointment.scheduledAt).toUTCString();
      if (patient?.isActive) {
        await notify(ctx, patient._id, {
          type: "appointment",
          title: "Upcoming appointment",
          body: `Reminder: your visit with Dr. ${doctor?.name ?? "your doctor"} is at ${when}.`,
        });
      }
      if (doctor?.isActive) {
        await notify(ctx, doctor._id, {
          type: "appointment",
          title: "Upcoming appointment",
          body: `Reminder: ${patient?.name ?? "a patient"} is booked with you at ${when}.`,
        });
      }
      await ctx.db.patch(appointment._id, { reminderSentAt: now });
      sent += 1;
    }
    return sent;
  },
});
