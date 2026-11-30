import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { actionErrorMessage, formatDate } from "../lib/ui";
import { PatientPicker, PatientSummary } from "./PatientPicker";
import { usePatientSelection } from "./usePatientSelection";

type PrescriptionStatus = Doc<"prescriptions">["status"];

export function PrescriptionsPanel({
  currentUser,
  selectedPatientId,
  onSelectPatient,
}: {
  currentUser: { _id: Id<"users">; role: "admin" | "doctor" | "patient" };
  selectedPatientId: Id<"users"> | "";
  onSelectPatient: (id: Id<"users">) => void;
}) {
  const { isDoctor, patients, patientId, setPatientId } = usePatientSelection(
    currentUser,
    selectedPatientId,
    onSelectPatient,
  );
  const prescriptions = useQuery(
    api.prescriptions.getPatientPrescriptions,
    patientId ? { patientId } : "skip",
  );
  const updateStatus = useMutation(api.prescriptions.updatePrescriptionStatus);
  const [statusFilter, setStatusFilter] = useState<"all" | PrescriptionStatus>(
    "active",
  );
  const [updatingId, setUpdatingId] = useState<Id<"prescriptions"> | null>(
    null,
  );
  const [error, setError] = useState("");
  const shown = prescriptions?.filter(
    (prescription) =>
      statusFilter === "all" || prescription.status === statusFilter,
  );

  async function handleStatus(
    prescription: Doc<"prescriptions">,
    status: "completed" | "discontinued",
  ) {
    if (
      status === "discontinued" &&
      !window.confirm(`Discontinue ${prescription.medication}?`)
    ) {
      return;
    }
    setUpdatingId(prescription._id);
    setError("");
    try {
      await updateStatus({ id: prescription._id, status });
    } catch (updateError) {
      setError(
        actionErrorMessage(updateError, "Could not update the prescription."),
      );
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className={isDoctor ? "dashboard-grid appointment-dashboard" : ""}>
      {isDoctor && patientId && (
        <section className="form-panel" aria-labelledby="rx-form-heading">
          <p className="eyebrow">NEW PRESCRIPTION</p>
          <h2 id="rx-form-heading">Prescribe medication</h2>
          <PrescriptionForm key={patientId} patientId={patientId} />
        </section>
      )}

      <section className="appointments-panel" aria-labelledby="rx-heading">
        <div className="directory-heading">
          <div>
            <p className="eyebrow">MEDICATIONS</p>
            <h2 id="rx-heading">
              {isDoctor ? "Patient prescriptions" : "My prescriptions"}
            </h2>
          </div>
          <span className="user-count">
            {prescriptions === undefined ? "…" : `${shown?.length} shown`}
          </span>
        </div>

        {isDoctor && (
          <PatientPicker
            patients={patients}
            patientId={patientId}
            onChange={setPatientId}
          />
        )}
        {isDoctor && patientId && <PatientSummary patientId={patientId} />}

        <div className="role-filters" aria-label="Filter prescriptions">
          {(
            [
              ["active", "Active"],
              ["completed", "Completed"],
              ["discontinued", "Discontinued"],
              ["all", "All"],
            ] as const
          ).map(([filter, label]) => (
            <button
              key={filter}
              type="button"
              className={`filter-button${statusFilter === filter ? " active" : ""}`}
              aria-pressed={statusFilter === filter}
              onClick={() => setStatusFilter(filter)}
            >
              {label}
              <span>
                {prescriptions === undefined
                  ? "…"
                  : filter === "all"
                    ? prescriptions.length
                    : prescriptions.filter((p) => p.status === filter).length}
              </span>
            </button>
          ))}
        </div>

        {error && (
          <p className="form-message error-message" role="alert">
            {error}
          </p>
        )}

        {isDoctor && patients?.length === 0 ? (
          <p className="empty-state">
            No patients are assigned to you yet. An administrator can assign patients, and patients who book with you are assigned automatically.
          </p>
        ) : prescriptions === undefined ? (
          <p className="empty-state">Loading prescriptions…</p>
        ) : shown?.length === 0 ? (
          <p className="empty-state">No prescriptions in this view.</p>
        ) : (
          <div className="appointment-list">
            {shown?.map((prescription) => (
              <article className="appointment-card" key={prescription._id}>
                <div className="appointment-main">
                  <div className="appointment-card-heading">
                    <h3>{prescription.medication}</h3>
                    <span
                      className={`status-badge status-${
                        prescription.status === "active"
                          ? "scheduled"
                          : prescription.status === "completed"
                            ? "completed"
                            : "cancelled"
                      }`}
                    >
                      {prescription.status}
                    </span>
                  </div>
                  <p className="appointment-date">
                    {prescription.dosage} · {prescription.frequency}
                    {prescription.durationDays
                      ? ` · ${prescription.durationDays} days`
                      : ""}
                  </p>
                  <p className="appointment-doctor">
                    Prescribed {formatDate(prescription.createdAt)} by Dr.{" "}
                    {prescription.doctorName}
                  </p>
                  {prescription.instructions && (
                    <p className="appointment-reason preserve-lines">
                      {prescription.instructions}
                    </p>
                  )}
                </div>
                {prescription.canManage &&
                  prescription.status === "active" && (
                    <div className="appointment-actions">
                      <button
                        className="text-button"
                        type="button"
                        disabled={updatingId !== null}
                        onClick={() => handleStatus(prescription, "completed")}
                      >
                        Complete
                      </button>
                      <button
                        className="text-button delete-button"
                        type="button"
                        disabled={updatingId !== null}
                        onClick={() =>
                          handleStatus(prescription, "discontinued")
                        }
                      >
                        Discontinue
                      </button>
                    </div>
                  )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function PrescriptionForm({ patientId }: { patientId: Id<"users"> }) {
  const createPrescription = useMutation(api.prescriptions.createPrescription);
  const records = useQuery(api.medicalRecords.getPatientRecords, { patientId });
  const [medication, setMedication] = useState("");
  const [dosage, setDosage] = useState("");
  const [frequency, setFrequency] = useState("");
  const [durationDays, setDurationDays] = useState("");
  const [instructions, setInstructions] = useState("");
  const [medicalRecordId, setMedicalRecordId] = useState<
    Id<"medicalRecords"> | ""
  >("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await createPrescription({
        patientId,
        medication,
        dosage,
        frequency,
        instructions,
        ...(durationDays ? { durationDays: Number(durationDays) } : {}),
        ...(medicalRecordId ? { medicalRecordId } : {}),
      });
      setMedication("");
      setDosage("");
      setFrequency("");
      setDurationDays("");
      setInstructions("");
      setMedicalRecordId("");
      setSuccess("Prescription issued.");
    } catch (saveError) {
      setError(
        actionErrorMessage(saveError, "Could not issue the prescription."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="user-form" onSubmit={handleSubmit}>
      <label className="form-field">
        <span>Medication</span>
        <input
          required
          maxLength={200}
          value={medication}
          onChange={(event) => setMedication(event.target.value)}
          placeholder="e.g. Amoxicillin"
        />
      </label>
      <label className="form-field">
        <span>Dosage</span>
        <input
          required
          maxLength={200}
          value={dosage}
          onChange={(event) => setDosage(event.target.value)}
          placeholder="e.g. 500 mg"
        />
      </label>
      <label className="form-field">
        <span>Frequency</span>
        <input
          required
          maxLength={200}
          value={frequency}
          onChange={(event) => setFrequency(event.target.value)}
          placeholder="e.g. Three times daily"
        />
      </label>
      <label className="form-field">
        <span>Duration in days (optional)</span>
        <input
          type="number"
          min={1}
          max={365}
          step={1}
          value={durationDays}
          onChange={(event) => setDurationDays(event.target.value)}
        />
      </label>
      <label className="form-field">
        <span>Related record (optional)</span>
        <select
          value={medicalRecordId}
          onChange={(event) =>
            setMedicalRecordId(event.target.value as Id<"medicalRecords"> | "")
          }
        >
          <option value="">None</option>
          {records?.map((record) => (
            <option key={record._id} value={record._id}>
              {formatDate(record.createdAt)} — {record.title}
            </option>
          ))}
        </select>
      </label>
      <label className="form-field">
        <span>Instructions (optional)</span>
        <textarea
          rows={3}
          maxLength={2000}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder="e.g. Take with food"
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
      <button className="submit-button" type="submit" disabled={saving}>
        {saving ? "Issuing…" : "Issue prescription"}
      </button>
    </form>
  );
}
