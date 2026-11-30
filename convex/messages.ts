import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireRole, requireUser } from "./lib/permissions";
import { logAudit } from "./lib/audit";
import { notify } from "./lib/notify";
import { hasCareRelationship } from "./lib/careTeam";

const MESSAGE_LIMIT = 2000;
const HISTORY_LIMIT = 500;

/** Doctors message their assigned patients; patients their assigned doctors. */
export const getContacts = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireRole(ctx, ["doctor", "patient"]);
    const otherRole: "doctor" | "patient" =
      user.role === "doctor" ? "patient" : "doctor";
    const assignments =
      user.role === "doctor"
        ? await ctx.db
            .query("doctorPatientAssignments")
            .withIndex("by_doctorId_and_patientId", (q) =>
              q.eq("doctorId", user._id),
            )
            .take(500)
        : await ctx.db
            .query("doctorPatientAssignments")
            .withIndex("by_patientId", (q) => q.eq("patientId", user._id))
            .take(100);
    const contacts = await Promise.all(
      assignments.map((assignment) =>
        ctx.db.get(
          user.role === "doctor" ? assignment.patientId : assignment.doctorId,
        ),
      ),
    );

    return contacts
      .filter((contact) => contact !== null)
      .filter((contact) => contact.isActive)
      .map((contact) => ({
        _id: contact._id,
        name: contact.name ?? "Profile not completed",
        role: otherRole,
      }));
  },
});

export const getMessages = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const messages =
      user.role === "admin"
        ? await ctx.db
            .query("messages")
            .withIndex("by_createdAt")
            .order("desc")
            .take(HISTORY_LIMIT)
        : await (async () => {
            const [sent, received] = await Promise.all([
              ctx.db
                .query("messages")
                .withIndex("by_senderId_and_createdAt", (q) =>
                  q.eq("senderId", user._id),
                )
                .order("desc")
                .take(HISTORY_LIMIT),
              ctx.db
                .query("messages")
                .withIndex("by_recipientId_and_createdAt", (q) =>
                  q.eq("recipientId", user._id),
                )
                .order("desc")
                .take(HISTORY_LIMIT),
            ]);
            return [...sent, ...received].sort(
              (a, b) => b.createdAt - a.createdAt,
            );
          })();

    return await Promise.all(
      messages.map(async (message) => {
        const [sender, recipient] = await Promise.all([
          ctx.db.get(message.senderId),
          ctx.db.get(message.recipientId),
        ]);
        return {
          ...message,
          senderName: sender?.name ?? "Unavailable account",
          senderRole: sender?.role ?? "patient",
          recipientName: recipient?.name ?? "Unavailable account",
          recipientRole: recipient?.role ?? "patient",
        };
      }),
    );
  },
});

export const sendMessage = mutation({
  args: {
    recipientId: v.id("users"),
    body: v.string(),
  },
  handler: async (ctx, { recipientId, body }) => {
    const sender = await requireRole(ctx, ["doctor", "patient"]);
    const recipient = await ctx.db.get(recipientId);
    const expectedRole = sender.role === "doctor" ? "patient" : "doctor";
    if (!recipient || !recipient.isActive || recipient.role !== expectedRole) {
      throw new Error("Choose an active doctor or patient to message.");
    }
    const [doctorId, patientId] =
      sender.role === "doctor"
        ? [sender._id, recipientId]
        : [recipientId, sender._id];
    if (!(await hasCareRelationship(ctx, doctorId, patientId))) {
      throw new Error(
        sender.role === "doctor"
          ? "You can only message patients assigned to you."
          : "You can only message doctors on your care team.",
      );
    }

    const trimmedBody = body.trim();
    if (!trimmedBody || trimmedBody.length > MESSAGE_LIMIT) {
      throw new Error(
        `Messages must be between 1 and ${MESSAGE_LIMIT} characters.`,
      );
    }

    const messageId = await ctx.db.insert("messages", {
      senderId: sender._id,
      recipientId,
      body: trimmedBody,
      createdAt: Date.now(),
    });

    // The audit entry records that a message was sent, never its contents.
    await logAudit(ctx, sender, {
      action: "message.sent",
      entityType: "message",
      entityId: messageId,
      patientId: sender.role === "patient" ? sender._id : recipientId,
    });
    await notify(ctx, recipientId, {
      type: "message",
      title: "New message",
      body: `${sender.role === "doctor" ? "Dr. " : ""}${sender.name ?? "Someone"} sent you a message.`,
    });
    return messageId;
  },
});
