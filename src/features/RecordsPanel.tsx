import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import {
  actionErrorMessage,
  formatAppointmentDate,
  formatDate,
} from "../lib/ui";
import { PatientPicker, PatientSummary } from "./PatientPicker";
import { usePatientSelection } from "./usePatientSelection";

type RecordType = Doc<"medicalRecords">["recordType"];

const recordTypeLabels: Record<RecordType, string> = {
  visit_note: "Visit note",
  diagnosis: "Diagnosis",
  lab_result: "Lab result",
  immunization: "Immunization",
  procedure: "Procedure",
};

export function RecordsPanel({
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
  const records = useQuery(
    api.medicalRecords.getPatientRecords,
    patientId ? { patientId } : "skip",
  );
  const [editing, setEditing] = useState<Doc<"medicalRecords"> | null>(null);
  const [typeFilter, setTypeFilter] = useState<"all" | RecordType>("all");
  const shown = records?.filter(
    (record) => typeFilter === "all" || record.recordType === typeFilter,
  );

  return (
    <div className={isDoctor ? "dashboard-grid appointment-dashboard" : ""}>
      {isDoctor && patientId && (
        <section className="form-panel" aria-labelledby="record-form-heading">
          <p className="eyebrow">CLINICAL ENTRY</p>
          <h2 id="record-form-heading">
            {editing ? "Amend record" : "Add a record"}
          </h2>
          <RecordForm
            key={editing?._id ?? `new-${patientId}`}
            patientId={patientId}
            editing={editing}
            onDone={() => setEditing(null)}
          />
        </section>
      )}

      <section className="appointments-panel" aria-labelledby="records-heading">
        <div className="directory-heading">
          <div>
            <p className="eyebrow">ELECTRONIC MEDICAL RECORD</p>
            <h2 id="records-heading">
              {isDoctor ? "Patient chart" : "My medical records"}
            </h2>
          </div>
          <span className="user-count">
            {records === undefined ? "…" : `${shown?.length} shown`}
          </span>
        </div>

        {isDoctor && (
          <PatientPicker
            patients={patients}
            patientId={patientId}
            onChange={(id) => {
              setPatientId(id);
              setEditing(null);
            }}
          />
        )}
        {isDoctor && patientId && <PatientSummary patientId={patientId} />}

        <div className="role-filters" aria-label="Filter records">
          {(["all", ...Object.keys(recordTypeLabels)] as const).map((type) => (
            <button
              key={type}
              type="button"
              className={`filter-button${typeFilter === type ? " active" : ""}`}
              aria-pressed={typeFilter === type}
              onClick={() => setTypeFilter(type as "all" | RecordType)}
            >
              {type === "all" ? "All" : recordTypeLabels[type as RecordType]}
            </button>
          ))}
        </div>

        {isDoctor && patients?.length === 0 ? (
          <p className="empty-state">
            No patients are assigned to you yet. An administrator can assign patients, and patients who book with you are assigned automatically.
          </p>
        ) : records === undefined ? (
          <p className="empty-state">Loading records…</p>
        ) : shown?.length === 0 ? (
          <p className="empty-state">No medical records yet.</p>
        ) : (
          <div className="appointment-list">
            {shown?.map((record) => (
              <article className="appointment-card" key={record._id}>
                <div className="appointment-main">
                  <div className="appointment-card-heading">
                    <h3>{record.title}</h3>
                    <span className="status-badge status-scheduled">
                      {recordTypeLabels[record.recordType]}
                    </span>
                  </div>
                  <p className="appointment-date">
                    {formatDate(record.createdAt)} · Dr. {record.doctorName}
                    {record.updatedAt !== record.createdAt &&
                      ` · amended ${formatDate(record.updatedAt)}`}
                  </p>
                  {record.diagnosis && (
                    <p className="appointment-doctor">
                      Diagnosis: {record.diagnosis}
                    </p>
                  )}
                  <p className="appointment-reason preserve-lines">
                    {record.notes}
                  </p>
                </div>
                {record.canEdit && (
                  <div className="appointment-actions">
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => setEditing(record)}
                    >
                      Amend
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

function RecordForm({
  patientId,
  editing,
  onDone,
}: {
  patientId: Id<"users">;
  editing: Doc<"medicalRecords"> | null;
  onDone: () => void;
}) {
  const createRecord = useMutation(api.medicalRecords.createRecord);
  const updateRecord = useMutation(api.medicalRecords.updateRecord);
  const appointments = useQuery(
    api.medicalRecords.getLinkableAppointments,
    editing ? "skip" : { patientId },
  );
  const [recordType, setRecordType] = useState<RecordType>(
    editing?.recordType ?? "visit_note",
  );
  const [title, setTitle] = useState(editing?.title ?? "");
  const [diagnosis, setDiagnosis] = useState(editing?.diagnosis ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [appointmentId, setAppointmentId] = useState<Id<"appointments"> | "">(
    "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const fields = { recordType, title, diagnosis, notes };
      if (editing) {
        await updateRecord({ id: editing._id, ...fields });
        onDone();
      } else {
        await createRecord({
          patientId,
          ...fields,
          ...(appointmentId ? { appointmentId } : {}),
        });
        setTitle("");
        setDiagnosis("");
        setNotes("");
        setAppointmentId("");
        setSuccess("Record added to the chart.");
      }
    } catch (saveError) {
      setError(actionErrorMessage(saveError, "Could not save the record."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="user-form" onSubmit={handleSubmit}>
      <label className="form-field">
        <span>Record type</span>
        <select
          value={recordType}
          onChange={(event) => setRecordType(event.target.value as RecordType)}
        >
          {Object.entries(recordTypeLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!editing && (
        <label className="form-field">
          <span>Linked appointment (optional)</span>
          <select
            value={appointmentId}
            onChange={(event) =>
              setAppointmentId(event.target.value as Id<"appointments"> | "")
            }
          >
            <option value="">None</option>
            {appointments?.map((appointment) => (
              <option key={appointment._id} value={appointment._id}>
                {formatAppointmentDate(appointment.scheduledAt)} —{" "}
                {appointment.reason}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="form-field">
        <span>Title</span>
        <input
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="e.g. Annual check-up"
        />
      </label>
      <label className="form-field">
        <span>Diagnosis (optional)</span>
        <input
          value={diagnosis}
          onChange={(event) => setDiagnosis(event.target.value)}
        />
      </label>
      <label className="form-field">
        <span>Clinical notes</span>
        <textarea
          required
          rows={6}
          maxLength={10000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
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
      <div className="form-actions">
        <button className="submit-button" type="submit" disabled={saving}>
          {saving ? "Saving…" : editing ? "Save amendment" : "Add record"}
        </button>
        {editing && (
          <button
            className="secondary-button"
            type="button"
            onClick={onDone}
            disabled={saving}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
