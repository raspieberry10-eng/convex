import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

export function PatientPicker({
  patients,
  patientId,
  onChange,
}: {
  patients: { _id: Id<"users">; name: string; isActive: boolean }[] | undefined;
  patientId: Id<"users"> | "";
  onChange: (id: Id<"users">) => void;
}) {
  return (
    <label className="form-field conversation-picker">
      <span>Patient</span>
      <select
        value={patientId}
        onChange={(event) => onChange(event.target.value as Id<"users">)}
        disabled={!patients || patients.length === 0}
      >
        {patients === undefined ? (
          <option value="">Loading patients…</option>
        ) : patients.length === 0 ? (
          <option value="">No patients yet</option>
        ) : (
          patients.map((patient) => (
            <option key={patient._id} value={patient._id}>
              {patient.name}
              {patient.isActive ? "" : " (suspended)"}
            </option>
          ))
        )}
      </select>
    </label>
  );
}

/** Safety summary shown at the top of a doctor's view of a chart. */
export function PatientSummary({ patientId }: { patientId: Id<"users"> }) {
  const profile = useQuery(api.profiles.getProfile, { userId: patientId });
  const details = profile?.patientProfile;
  if (!profile) {
    return null;
  }
  return (
    <div className="patient-summary">
      <div>
        <span className="stat-label">Allergies</span>
        <strong className={details?.allergies ? "allergy-alert" : ""}>
          {details?.allergies ?? "None recorded"}
        </strong>
      </div>
      <div>
        <span className="stat-label">Conditions</span>
        <strong>{details?.chronicConditions ?? "None recorded"}</strong>
      </div>
      <div>
        <span className="stat-label">Blood type</span>
        <strong>{details?.bloodType ?? "—"}</strong>
      </div>
      <div>
        <span className="stat-label">Date of birth</span>
        <strong>{details?.dateOfBirth ?? "—"}</strong>
      </div>
    </div>
  );
}
