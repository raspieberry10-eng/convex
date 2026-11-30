import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { actionErrorMessage, formatDate } from "../lib/ui";

/** Admin screen: assign patients to doctors and review/remove assignments. */
export function AssignmentsPanel() {
  const users = useQuery(api.users.getUsers, {});
  const assignments = useQuery(api.assignments.getAllAssignments, {});
  const assignDoctor = useMutation(api.assignments.assignDoctor);
  const unassignDoctor = useMutation(api.assignments.unassignDoctor);
  const [patientId, setPatientId] = useState<Id<"users"> | "">("");
  const [doctorId, setDoctorId] = useState<Id<"users"> | "">("");
  const [doctorFilter, setDoctorFilter] = useState<Id<"users"> | "all">("all");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const byName = (a: { name?: string }, b: { name?: string }) =>
    (a.name ?? "").localeCompare(b.name ?? "");
  const activePatients =
    users?.filter((u) => u.role === "patient" && u.isActive).sort(byName) ?? [];
  const activeDoctors =
    users?.filter((u) => u.role === "doctor" && u.isActive).sort(byName) ?? [];
  const allDoctors = users?.filter((u) => u.role === "doctor").sort(byName) ?? [];

  const countByDoctor = new Map<string, number>();
  for (const assignment of assignments ?? []) {
    countByDoctor.set(
      assignment.doctorId,
      (countByDoctor.get(assignment.doctorId) ?? 0) + 1,
    );
  }
  const assignedPatientIds = new Set(assignments?.map((a) => a.patientId));
  const unassignedCount = activePatients.filter(
    (p) => !assignedPatientIds.has(p._id),
  ).length;

  const needle = search.trim().toLowerCase();
  const shown = assignments?.filter(
    (a) =>
      (doctorFilter === "all" || a.doctorId === doctorFilter) &&
      [a.patientName, a.doctorName, a.patientEmail ?? ""].some((value) =>
        value.toLowerCase().includes(needle),
      ),
  );

  async function handleAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!patientId || !doctorId) {
      setError("Choose a patient and a doctor.");
      return;
    }
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await assignDoctor({ patientId, doctorId });
      const patient = activePatients.find((p) => p._id === patientId);
      const doctor = activeDoctors.find((d) => d._id === doctorId);
      setSuccess(`${patient?.name ?? "Patient"} assigned to Dr. ${doctor?.name ?? "doctor"}.`);
      setPatientId("");
    } catch (assignError) {
      setError(actionErrorMessage(assignError, "Could not assign the doctor."));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(assignment: NonNullable<typeof assignments>[number]) {
    if (
      !window.confirm(
        `Unassign ${assignment.patientName} from Dr. ${assignment.doctorName}? The doctor will lose access to this patient's records and chat.`,
      )
    ) {
      return;
    }
    setRemovingId(assignment._id);
    setError("");
    setSuccess("");
    try {
      await unassignDoctor({ assignmentId: assignment._id });
      setSuccess(`${assignment.patientName} unassigned from Dr. ${assignment.doctorName}.`);
    } catch (removeError) {
      setError(actionErrorMessage(removeError, "Could not remove the assignment."));
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="dashboard-grid appointment-dashboard">
      <section className="form-panel" aria-labelledby="assign-heading">
        <p className="eyebrow">CARE TEAMS</p>
        <h2 id="assign-heading">Assign a doctor</h2>
        <p className="form-hint">
          An assigned doctor can see the patient's records, prescriptions, and
          health profile, and can message them. Patients who book a doctor are
          assigned automatically.
        </p>
        <form className="user-form" onSubmit={handleAssign}>
          <label className="form-field">
            <span>Patient</span>
            <select
              required
              value={patientId}
              onChange={(event) => setPatientId(event.target.value as Id<"users"> | "")}
            >
              <option value="">Select a patient</option>
              {activePatients.map((patient) => (
                <option key={patient._id} value={patient._id}>
                  {patient.name ?? "Profile not completed"}
                  {assignedPatientIds.has(patient._id) ? "" : " (unassigned)"}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Doctor</span>
            <select
              required
              value={doctorId}
              onChange={(event) => setDoctorId(event.target.value as Id<"users"> | "")}
            >
              <option value="">Select a doctor</option>
              {activeDoctors.map((doctor) => (
                <option key={doctor._id} value={doctor._id}>
                  {doctor.name ?? "Doctor"} · {countByDoctor.get(doctor._id) ?? 0} patients
                </option>
              ))}
            </select>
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
            {saving ? "Assigning…" : "Assign doctor"}
          </button>
        </form>
      </section>

      <section className="appointments-panel" aria-labelledby="assignments-heading">
        <div className="directory-heading">
          <div>
            <p className="eyebrow">ADMIN ONLY</p>
            <h2 id="assignments-heading">Doctor–patient assignments</h2>
          </div>
          <span className="user-count">
            {assignments === undefined
              ? "…"
              : `${shown?.length} shown · ${unassignedCount} patients unassigned`}
          </span>
        </div>
        <label className="search-field">
          <span className="visually-hidden">Search assignments</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search patient or doctor"
          />
        </label>
        <label className="form-field conversation-picker">
          <span>Doctor</span>
          <select
            value={doctorFilter}
            onChange={(event) => setDoctorFilter(event.target.value as Id<"users"> | "all")}
          >
            <option value="all">All doctors ({assignments?.length ?? "…"})</option>
            {allDoctors.map((doctor) => (
              <option key={doctor._id} value={doctor._id}>
                {doctor.name ?? "Doctor"} ({countByDoctor.get(doctor._id) ?? 0})
                {doctor.isActive ? "" : " — suspended"}
              </option>
            ))}
          </select>
        </label>

        {assignments === undefined ? (
          <p className="empty-state">Loading assignments…</p>
        ) : shown?.length === 0 ? (
          <p className="empty-state">No assignments match.</p>
        ) : (
          <div className="user-list">
            {shown?.map((assignment) => (
              <article className="user-card" key={assignment._id}>
                <div>
                  <h3>{assignment.patientName}</h3>
                  <p>
                    Dr. {assignment.doctorName} · since {formatDate(assignment.assignedAt)}
                  </p>
                  {(!assignment.patientActive || !assignment.doctorActive) && (
                    <p className="inactive-label">
                      {!assignment.patientActive ? "Patient suspended" : "Doctor suspended"}
                    </p>
                  )}
                </div>
                <div className="user-card-actions">
                  <button
                    className="text-button delete-button"
                    type="button"
                    disabled={removingId !== null}
                    onClick={() => handleRemove(assignment)}
                  >
                    {removingId === assignment._id ? "Removing…" : "Unassign"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
