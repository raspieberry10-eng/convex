import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { actionErrorMessage, describeDevice, formatRelative } from "../lib/ui";

type SessionRow = {
  sessionId: string;
  creationTime: number;
  lastRefreshedAt: number;
  userAgent: string | null;
  isCurrent?: boolean;
};
type Policy = { inactivityMs: number; maxLifetimeMs: number };

/** Sessions that haven't hit the inactivity or lifetime limit yet. */
function activeOnly(sessions: SessionRow[], policy: Policy, now: number) {
  return sessions.filter(
    (session) =>
      session.lastRefreshedAt + policy.inactivityMs > now &&
      session.creationTime + policy.maxLifetimeMs > now,
  );
}

/** Profile page: the signed-in user's own devices. */
export function MySessions({ now }: { now: number }) {
  const data = useQuery(api.sessions.getMySessions, {});
  const revokeMyOtherSessions = useMutation(api.sessions.revokeMyOtherSessions);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const sessions =
    data && now > 0 ? activeOnly(data.sessions, data.policy, now) : [];
  const others = sessions.filter((session) => !session.isCurrent);

  async function revoke(sessionId?: string) {
    if (!password) {
      setError("Enter your password to sign out other devices.");
      return;
    }
    setBusy(sessionId ?? "all");
    setError("");
    setSuccess("");
    try {
      const count = await revokeMyOtherSessions({
        password,
        ...(sessionId ? { sessionId } : {}),
      });
      setPassword("");
      setSuccess(
        count === 0
          ? "No other devices were signed in."
          : `Signed out ${count} other device${count === 1 ? "" : "s"}.`,
      );
    } catch (revokeError) {
      setError(actionErrorMessage(revokeError, "Could not sign out devices."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <p className="eyebrow">ACTIVE SESSIONS</p>
      {data === undefined ? (
        <p className="form-hint">Loading sessions…</p>
      ) : (
        <>
          <div className="user-list">
            {sessions.map((session) => (
              <article className="user-card" key={session.sessionId}>
                <div>
                  <h3>
                    {describeDevice(session.userAgent)}
                    {session.isCurrent && (
                      <span className="role-badge session-current">This device</span>
                    )}
                  </h3>
                  <p>
                    Signed in {formatRelative(session.creationTime, now)} · active{" "}
                    {formatRelative(session.lastRefreshedAt, now)}
                  </p>
                </div>
                {!session.isCurrent && (
                  <div className="user-card-actions">
                    <button
                      className="text-button delete-button"
                      type="button"
                      disabled={busy !== null}
                      onClick={() => revoke(session.sessionId)}
                    >
                      {busy === session.sessionId ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
          {others.length > 0 && (
            <form
              className="user-form session-revoke-form"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                void revoke();
              }}
            >
              <label className="form-field">
                <span>Confirm with your password</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <span className="field-hint">
                  Needed to sign out another device, so a stolen session can't
                  lock you out.
                </span>
              </label>
              <button
                className="secondary-button"
                type="submit"
                disabled={busy !== null}
              >
                {busy === "all"
                  ? "Signing out…"
                  : `Sign out ${others.length} other device${others.length === 1 ? "" : "s"}`}
              </button>
            </form>
          )}
          {others.length === 0 && (
            <p className="form-hint">You're only signed in on this device.</p>
          )}
          {error && (
            <p className="form-message error-message" role="alert">
              {error}
            </p>
          )}
          {success && (
            <p className="form-message success-message" role="status">
              {success}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** People page (admin): another user's sessions and a sign-out-everywhere. */
export function UserSessionsAdmin({
  userId,
  userName,
  now,
}: {
  userId: Id<"users">;
  userName: string;
  now: number;
}) {
  const data = useQuery(api.sessions.getUserSessions, { userId });
  const revokeUserSessions = useMutation(api.sessions.revokeUserSessions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const sessions =
    data && now > 0 ? activeOnly(data.sessions, data.policy, now) : [];

  async function handleRevoke() {
    if (!window.confirm(`Sign ${userName} out of every device?`)) {
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const count = await revokeUserSessions({ userId });
      setSuccess(
        count === 0
          ? `${userName} had no active sessions.`
          : `Signed ${userName} out of ${count} device${count === 1 ? "" : "s"}.`,
      );
    } catch (revokeError) {
      setError(actionErrorMessage(revokeError, "Could not sign the user out."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="eyebrow">SESSIONS</p>
      {data === undefined ? (
        <p className="form-hint">Loading sessions…</p>
      ) : sessions.length === 0 ? (
        <p className="form-hint">Not signed in anywhere right now.</p>
      ) : (
        <ul className="session-list">
          {sessions.map((session) => (
            <li key={session.sessionId}>
              {describeDevice(session.userAgent)} · active{" "}
              {formatRelative(session.lastRefreshedAt, now)}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="form-message error-message" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="form-message success-message" role="status">
          {success}
        </p>
      )}
      <button
        className="secondary-button"
        type="button"
        disabled={busy || sessions.length === 0}
        onClick={handleRevoke}
      >
        {busy ? "Signing out…" : "Sign out everywhere"}
      </button>
    </div>
  );
}
