import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";
import { api } from "../../convex/_generated/api";
import { actionErrorMessage } from "../lib/ui";

function changePasswordMessage(code: string) {
  switch (code) {
    case "INVALID_CREDENTIALS":
      return "Your current password is incorrect.";
    case "PASSWORD_TOO_SHORT":
      return `New password must be at least ${DEFAULT_MIN_PASSWORD_LENGTH} characters.`;
    case "PASSWORD_TOO_LONG":
      return "New password is too long.";
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return "New password can't start or end with a space.";
    case "PASSWORD_TOO_COMMON":
      return "Choose a less common password.";
    case "RATE_LIMITED":
      return "Too many attempts. Please wait and try again.";
    case "NOT_LOGGED_IN":
      return "Your session expired. Please sign in again.";
    default:
      return "Could not change your password.";
  }
}

export function ChangePasswordForm() {
  const changePassword = useMutation(api.auth.changePassword);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (newPassword !== confirmPassword) {
      setError("The new passwords don't match.");
      return;
    }
    setSaving(true);
    try {
      const result = await changePassword({
        currentPassword,
        newPassword,
        signOutOtherSessions: true,
      });
      if (result.success) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setSuccess("Password changed. Other devices were signed out.");
      } else {
        setError(changePasswordMessage(result.userError.error));
      }
    } catch (changeError) {
      setError(actionErrorMessage(changeError, "Could not change your password."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="user-form" onSubmit={handleSubmit}>
      <p className="eyebrow">SECURITY</p>
      <label className="form-field">
        <span>Current password</span>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
        />
      </label>
      <label className="form-field">
        <span>New password</span>
        <input
          type="password"
          required
          autoComplete="new-password"
          minLength={DEFAULT_MIN_PASSWORD_LENGTH}
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
      </label>
      <label className="form-field">
        <span>Confirm new password</span>
        <input
          type="password"
          required
          autoComplete="new-password"
          minLength={DEFAULT_MIN_PASSWORD_LENGTH}
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
      </label>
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
      <button className="secondary-button" type="submit" disabled={saving}>
        {saving ? "Changing…" : "Change password"}
      </button>
    </form>
  );
}
