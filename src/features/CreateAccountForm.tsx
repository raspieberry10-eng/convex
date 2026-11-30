import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";
import { api } from "../../convex/_generated/api";
import { actionErrorMessage } from "../lib/ui";

/** Admin form for registering a doctor or patient with a temporary password. */
export function CreateAccountForm() {
  const createAccount = useMutation(api.users.createAccount);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"patient" | "doctor">("patient");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{
    email: string;
    role: string;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setCreated(null);
    try {
      await createAccount({ name, email, role, temporaryPassword });
      setCreated({ email: email.trim().toLowerCase(), role });
      setName("");
      setEmail("");
      setTemporaryPassword("");
    } catch (createError) {
      setError(actionErrorMessage(createError, "Could not create the account."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="user-form" onSubmit={handleSubmit}>
      <label className="form-field">
        <span>Role</span>
        <select
          value={role}
          onChange={(event) =>
            setRole(event.target.value as "patient" | "doctor")
          }
        >
          <option value="patient">Patient</option>
          <option value="doctor">Doctor</option>
        </select>
      </label>
      <label className="form-field">
        <span>Full name</span>
        <input
          required
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="form-field">
        <span>Email (used to sign in)</span>
        <input
          type="email"
          required
          autoComplete="off"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <label className="form-field">
        <span>Temporary password</span>
        <input
          type="text"
          required
          autoComplete="new-password"
          minLength={DEFAULT_MIN_PASSWORD_LENGTH}
          value={temporaryPassword}
          onChange={(event) => setTemporaryPassword(event.target.value)}
        />
        <span className="field-hint">
          At least {DEFAULT_MIN_PASSWORD_LENGTH} characters. Share it privately;
          they should change it after signing in.
        </span>
      </label>
      {error && (
        <p className="form-message error-message" role="alert">
          {error}
        </p>
      )}
      {created && (
        <p className="form-message success-message" role="status">
          {created.role === "doctor" ? "Doctor" : "Patient"} account created.
          They can sign in as {created.email}.
        </p>
      )}
      <button className="submit-button" type="submit" disabled={saving}>
        {saving
          ? "Creating…"
          : role === "doctor"
            ? "Register doctor"
            : "Register patient"}
      </button>
    </form>
  );
}
