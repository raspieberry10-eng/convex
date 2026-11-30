import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { actionErrorMessage, formatRelative } from "../lib/ui";

type NotificationType = Doc<"notifications">["type"];

const typeLabels: Record<NotificationType, string> = {
  appointment: "Appointment",
  message: "Message",
  medical_record: "Record",
  prescription: "Prescription",
  account: "Account",
};

export function NotificationsPanel({ now }: { now: number }) {
  const notifications = useQuery(api.notifications.getNotifications, {});
  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);
  const deleteNotification = useMutation(api.notifications.deleteNotification);
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [error, setError] = useState("");
  const unreadCount = notifications?.filter((n) => !n.isRead).length ?? 0;
  const shown = notifications?.filter((n) => !showUnreadOnly || !n.isRead);

  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (actionError) {
      setError(actionErrorMessage(actionError, "Could not update notifications."));
    }
  }

  return (
    <section className="appointments-panel" aria-labelledby="notifications-heading">
      <div className="directory-heading">
        <div>
          <p className="eyebrow">ALERTS</p>
          <h2 id="notifications-heading">Notifications</h2>
        </div>
        <button
          className="secondary-button"
          type="button"
          disabled={unreadCount === 0}
          onClick={() => run(() => markAllRead({}))}
        >
          Mark all read
        </button>
      </div>
      <div className="role-filters" aria-label="Filter notifications">
        <button
          type="button"
          className={`filter-button${!showUnreadOnly ? " active" : ""}`}
          aria-pressed={!showUnreadOnly}
          onClick={() => setShowUnreadOnly(false)}
        >
          All<span>{notifications?.length ?? "…"}</span>
        </button>
        <button
          type="button"
          className={`filter-button${showUnreadOnly ? " active" : ""}`}
          aria-pressed={showUnreadOnly}
          onClick={() => setShowUnreadOnly(true)}
        >
          Unread<span>{notifications === undefined ? "…" : unreadCount}</span>
        </button>
      </div>
      {error && (
        <p className="form-message error-message" role="alert">
          {error}
        </p>
      )}
      {notifications === undefined ? (
        <p className="empty-state">Loading notifications…</p>
      ) : shown?.length === 0 ? (
        <p className="empty-state">You're all caught up.</p>
      ) : (
        <div className="appointment-list">
          {shown?.map((notification) => (
            <article
              className={`appointment-card notification-card${notification.isRead ? "" : " unread"}`}
              key={notification._id}
            >
              <div className="appointment-main">
                <div className="appointment-card-heading">
                  <h3>{notification.title}</h3>
                  <span className="role-badge">{typeLabels[notification.type]}</span>
                </div>
                <p className="appointment-reason">{notification.body}</p>
                <p className="appointment-date">
                  {now > 0 ? formatRelative(notification.createdAt, now) : ""}
                </p>
              </div>
              <div className="appointment-actions">
                {!notification.isRead && (
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => run(() => markRead({ id: notification._id }))}
                  >
                    Mark read
                  </button>
                )}
                <button
                  className="text-button delete-button"
                  type="button"
                  onClick={() =>
                    run(() => deleteNotification({ id: notification._id }))
                  }
                >
                  Dismiss
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
