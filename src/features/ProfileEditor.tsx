import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { actionErrorMessage } from "../lib/ui";

type FieldSpec = {
  key: string;
  label: string;
  type?: "text" | "date" | "tel" | "textarea" | "select";
  options?: string[];
  hint?: string;
};

const patientFields: FieldSpec[] = [
  { key: "dateOfBirth", label: "Date of birth", type: "date" },
  {
    key: "gender",
    label: "Gender",
    type: "select",
    options: ["", "Female", "Male", "Non-binary", "Prefer not to say"],
  },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "address", label: "Address", type: "textarea" },
  {
    key: "bloodType",
    label: "Blood type",
    type: "select",
    options: ["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"],
  },
  {
    key: "allergies",
    label: "Allergies",
    type: "textarea",
    hint: "Shown to your doctors on your chart.",
  },
  { key: "chronicConditions", label: "Chronic conditions", type: "textarea" },
  { key: "emergencyContactName", label: "Emergency contact name" },
  { key: "emergencyContactPhone", label: "Emergency contact phone", type: "tel" },
];

const doctorFields: FieldSpec[] = [
  { key: "specialty", label: "Specialty", hint: "Shown to patients when booking." },
  { key: "licenseNumber", label: "License number", hint: "Visible only to you and admins." },
  { key: "phone", label: "Clinic phone", type: "tel" },
  { key: "availability", label: "Availability", hint: "e.g. Mon–Fri, 9am–5pm" },
  { key: "bio", label: "Bio", type: "textarea" },
];

/**
 * Edits the role-specific profile (patient health details or doctor practice
 * details) for one user. Used for a user's own profile and by admins.
 */
export function ProfileEditor({ userId }: { userId: Id<"users"> }) {
  const profile = useQuery(api.profiles.getProfile, { userId });

  if (profile === undefined) {
    return <p className="empty-state">Loading profile…</p>;
  }
  if (profile === null) {
    return <p className="empty-state">Account not found.</p>;
  }
  if (profile.role === "admin") {
    return (
      <p className="form-hint">
        Administrator accounts don't have a patient or doctor profile.
      </p>
    );
  }

  const initial: Record<string, string> = {};
  const source =
    profile.role === "patient" ? profile.patientProfile : profile.doctorProfile;
  for (const [key, value] of Object.entries(source ?? {})) {
    if (typeof value === "string") {
      initial[key] = value;
    }
  }

  return (
    <ProfileForm
      // Re-mount when switching users so the form starts from their data.
      key={userId}
      userId={userId}
      role={profile.role}
      initial={initial}
    />
  );
}

function ProfileForm({
  userId,
  role,
  initial,
}: {
  userId: Id<"users">;
  role: "patient" | "doctor";
  initial: Record<string, string>;
}) {
  const savePatientProfile = useMutation(api.profiles.savePatientProfile);
  const saveDoctorProfile = useMutation(api.profiles.saveDoctorProfile);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const fields = role === "patient" ? patientFields : doctorFields;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const payload: Record<string, string> = {};
      for (const field of fields) {
        payload[field.key] = values[field.key] ?? "";
      }
      if (role === "patient") {
        await savePatientProfile({ userId, ...payload });
      } else {
        await saveDoctorProfile({ userId, ...payload });
      }
      setSuccess("Profile saved.");
    } catch (saveError) {
      setError(actionErrorMessage(saveError, "Could not save the profile."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="user-form" onSubmit={handleSubmit}>
      <p className="eyebrow">
        {role === "patient" ? "HEALTH PROFILE" : "PRACTICE PROFILE"}
      </p>
      {fields.map((field) => {
        const value = values[field.key] ?? "";
        const onChange = (next: string) =>
          setValues((current) => ({ ...current, [field.key]: next }));
        return (
          <label className="form-field" key={field.key}>
            <span>{field.label}</span>
            {field.type === "textarea" ? (
              <textarea
                rows={2}
                maxLength={500}
                value={value}
                onChange={(event) => onChange(event.target.value)}
              />
            ) : field.type === "select" ? (
              <select
                value={value}
                onChange={(event) => onChange(event.target.value)}
              >
                {field.options?.map((option) => (
                  <option key={option} value={option}>
                    {option || "Not specified"}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={field.type ?? "text"}
                maxLength={500}
                value={value}
                onChange={(event) => onChange(event.target.value)}
              />
            )}
            {field.hint && <span className="field-hint">{field.hint}</span>}
          </label>
        );
      })}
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
      <button className="submit-button" type="submit" disabled={saving}>
        {saving ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}
