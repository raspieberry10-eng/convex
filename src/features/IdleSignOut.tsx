import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../../convex/_generated/api";
import {
  IDLE_TIMEOUT_MINUTES,
  IDLE_WARNING_SECONDS,
} from "../../convex/lib/sessionConfig";
import { IDLE_NOTICE_KEY } from "../lib/ui";

const ACTIVITY_KEY = "careflow:lastActivity";

const ACTIVITY_EVENTS = ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"] as const;

function readShared() {
  try {
    return Number(window.localStorage.getItem(ACTIVITY_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeShared(time: number) {
  try {
    window.localStorage.setItem(ACTIVITY_KEY, String(time));
  } catch {
    // Storage can be blocked (private mode); each tab then tracks itself.
  }
}

/**
 * Signs the user out after a period with no keyboard, mouse, or touch input,
 * with a countdown warning first. Activity in any tab counts for all tabs.
 */
export function IdleSignOut({ role }: { role: "admin" | "doctor" | "patient" }) {
  const { signOut } = useAuthActions();
  const recordIdleSignOut = useMutation(api.sessions.recordIdleSignOut);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastActivity = useRef(0);
  const warningShown = useRef(false);
  const signingOut = useRef(false);
  const limitMs = IDLE_TIMEOUT_MINUTES[role] * 60_000;
  const warnMs = IDLE_WARNING_SECONDS * 1000;

  useEffect(() => {
    lastActivity.current = Date.now();
    writeShared(lastActivity.current);

    const markActive = (event?: Event) => {
      // Once the warning is up, only a deliberate action keeps the session.
      if (warningShown.current && event?.type === "pointermove") {
        return;
      }
      const now = Date.now();
      // Throttle storage writes; precision of a few seconds is plenty.
      if (now - lastActivity.current > 5_000 || warningShown.current) {
        lastActivity.current = now;
        writeShared(now);
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === ACTIVITY_KEY && event.newValue) {
        lastActivity.current = Math.max(lastActivity.current, Number(event.newValue));
      }
    };

    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, markActive, { passive: true });
    }
    window.addEventListener("storage", onStorage);

    const timer = window.setInterval(() => {
      const latest = Math.max(lastActivity.current, readShared());
      lastActivity.current = latest;
      const idleFor = Date.now() - latest;
      if (idleFor >= limitMs) {
        if (signingOut.current) return;
        signingOut.current = true;
        window.clearInterval(timer);
        void (async () => {
          try {
            await recordIdleSignOut({});
          } catch {
            // Logging is best effort; signing out is what matters.
          }
          try {
            window.sessionStorage.setItem(IDLE_NOTICE_KEY, "1");
          } catch {
            // The sign-in screen just won't explain why.
          }
          await signOut();
        })();
      } else if (idleFor >= limitMs - warnMs) {
        warningShown.current = true;
        setSecondsLeft(Math.ceil((limitMs - idleFor) / 1000));
      } else if (warningShown.current) {
        warningShown.current = false;
        setSecondsLeft(null);
      }
    }, 1_000);

    return () => {
      window.clearInterval(timer);
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, markActive);
      }
      window.removeEventListener("storage", onStorage);
    };
  }, [limitMs, warnMs, recordIdleSignOut, signOut]);

  if (secondsLeft === null) {
    return null;
  }

  return (
    <div className="idle-overlay">
      <div
        className="idle-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-title"
        aria-describedby="idle-body"
      >
        <h2 id="idle-title">Are you still there?</h2>
        <p id="idle-body">
          For your privacy you'll be signed out in{" "}
          <strong>{secondsLeft}</strong> second{secondsLeft === 1 ? "" : "s"}.
        </p>
        <div className="form-actions">
          <button
            className="submit-button"
            type="button"
            autoFocus
            onClick={() => {
              lastActivity.current = Date.now();
              writeShared(lastActivity.current);
              warningShown.current = false;
              setSecondsLeft(null);
            }}
          >
            Stay signed in
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={() => void signOut()}
          >
            Sign out now
          </button>
        </div>
      </div>
    </div>
  );
}
