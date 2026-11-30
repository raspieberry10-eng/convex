/**
 * Session policy, shared by the server (token lifetimes) and the browser (idle
 * sign-out). Plain constants only, so the client can import this file.
 */

/** A session ends if no client refreshes it for this long (app closed). */
export const SESSION_INACTIVITY_SECONDS = 30 * 60;

/** A session ends this long after sign-in no matter what: one clinic shift. */
export const SESSION_MAX_LIFETIME_SECONDS = 12 * 60 * 60;

/** Signed-in users with no keyboard/mouse/touch activity are signed out. */
export const IDLE_TIMEOUT_MINUTES = {
  admin: 15,
  doctor: 15,
  patient: 30,
} as const;

/** How long before the idle sign-out the warning appears. */
export const IDLE_WARNING_SECONDS = 60;
