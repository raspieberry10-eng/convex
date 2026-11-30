export function actionErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) {
    return fallback;
  }

  const serverMessage = error.message.match(
    /(?:Server Error )?Uncaught Error: ([\s\S]*?)(?:\s+at handler \(|\s+Called by client|$)/,
  )?.[1];
  if (
    error.message.includes("[CONVEX ") ||
    error.message.includes("[Request ID:")
  ) {
    if (!serverMessage) {
      return fallback;
    }
    if (
      serverMessage ===
      "Cannot change this user's role while they have appointments."
    ) {
      return "This account has appointments. Create a new account to use a different role.";
    }
    return serverMessage.trim();
  }

  return error.message;
}

export function toLocalDateTimeInput(timestamp: number) {
  const localTime = new Date(
    timestamp - new Date(timestamp).getTimezoneOffset() * 60_000,
  );
  return localTime.toISOString().slice(0, 16);
}

export function formatAppointmentDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

export function formatMessageDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

export function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(timestamp));
}

export function formatRelative(timestamp: number, now: number) {
  const minutes = Math.round((now - timestamp) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return formatMessageDate(timestamp);
}

/** "Chrome on Windows"-style label from a user agent string. */
export function describeDevice(userAgent: string | null) {
  if (!userAgent) {
    return "Unknown device";
  }
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\//.test(userAgent)
        ? "Firefox"
        : /Chrome\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : "Browser";
  const os = /Windows/.test(userAgent)
    ? "Windows"
    : /Android/.test(userAgent)
      ? "Android"
      : /iPhone|iPad|iPod/.test(userAgent)
        ? "iOS"
        : /Mac OS X/.test(userAgent)
          ? "macOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : "unknown OS";
  return `${browser} on ${os}`;
}

/** Set before an idle sign-out so the sign-in screen can explain it. */
export const IDLE_NOTICE_KEY = "careflow:idleSignOut";
