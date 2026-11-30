import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { formatAppointmentDate, formatDate } from "../lib/ui";

function ageFrom(dateOfBirth: string | null, now: number) {
  if (!dateOfBirth || now === 0) return null;
  const born = new Date(dateOfBirth).getTime();
  if (Number.isNaN(born)) return null;
  return Math.floor((now - born) / (365.25 * 24 * 60 * 60 * 1000));
}

/** Doctor screen: the patients assigned to them. */
export function MyPatientsPanel({
  now,
  onOpen,
}: {
  now: number;
  onOpen: (section: "records" | "prescriptions", patientId: Id<"users">) => void;
}) {
  const patients = useQuery(api.assignments.getMyAssignedPatients, {});
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const shown = patients?.filter((patient) =>
    [patient.name, patient.email ?? "", patient.allergies ?? "", patient.chronicConditions ?? ""]
      .some((value) => value.toLowerCase().includes(needle)),
  );

  return (
    <section className="appointments-panel" aria-labelledby="my-patients-heading">
      <div className="directory-heading">
        <div>
          <p className="eyebrow">CARE TEAM</p>
          <h2 id="my-patients-heading">My assigned patients</h2>
        </div>
        <span className="user-count">
          {patients === undefined ? "…" : `${shown?.length} of ${patients.length}`}
        </span>
      </div>
      <label className="search-field">
        <span className="visually-hidden">Search patients</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, email, allergy, or condition"
        />
      </label>

      {patients === undefined ? (
        <p className="empty-state">Loading patients…</p>
      ) : patients.length === 0 ? (
        <p className="empty-state">
          No patients are assigned to you yet. An administrator can assign
          patients, and patients who book with you are assigned automatically.
        </p>
      ) : shown?.length === 0 ? (
        <p className="empty-state">No patients match.</p>
      ) : (
        <div className="appointment-list">
          {shown?.map((patient) => {
            const age = ageFrom(patient.dateOfBirth, now);
            const upcoming = patient.appointmentTimes
              .filter((time) => time >= now)
              .sort((a, b) => a - b)[0];
            const last = patient.appointmentTimes
              .filter((time) => time < now)
              .sort((a, b) => b - a)[0];
            return (
              <article className="appointment-card" key={patient._id}>
                <div className="appointment-main">
                  <div className="appointment-card-heading">
                    <h3>{patient.name}</h3>
                    {!patient.isActive && (
                      <span className="status-badge status-cancelled">suspended</span>
                    )}
                  </div>
                  <p className="appointment-date">
                    {[
                      age !== null ? `${age} yrs` : null,
                      patient.bloodType,
                      patient.phone,
                      patient.email,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className={`appointment-doctor${patient.allergies ? " allergy-alert" : ""}`}>
                    Allergies: {patient.allergies ?? "none recorded"}
                  </p>
                  {patient.chronicConditions && (
                    <p className="appointment-reason">
                      Conditions: {patient.chronicConditions}
                    </p>
                  )}
                  <p className="appointment-reason">
                    {upcoming
                      ? `Next visit: ${formatAppointmentDate(upcoming)}`
                      : last
                        ? `Last visit: ${formatAppointmentDate(last)}`
                        : "No visits yet"}
                    {` · assigned ${formatDate(patient.assignedAt)}`}
                  </p>
                </div>
                <div className="appointment-actions">
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => onOpen("records", patient._id)}
                  >
                    Records
                  </button>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => onOpen("prescriptions", patient._id)}
                  >
                    Prescriptions
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Patient: the doctors on their care team, shown on the Profile page. */
export function MyDoctorsList() {
  const doctors = useQuery(api.assignments.getMyDoctors, {});
  return (
    <div>
      <p className="eyebrow">MY CARE TEAM</p>
      {doctors === undefined ? (
        <p className="form-hint">Loading…</p>
      ) : doctors.length === 0 ? (
        <p className="form-hint">
          No doctor is assigned yet. Booking an appointment adds that doctor to
          your care team.
        </p>
      ) : (
        <div className="user-list">
          {doctors.map((doctor) => (
            <article className="user-card" key={doctor._id}>
              <div>
                <h3>Dr. {doctor.name}</h3>
                <p>
                  {[doctor.specialty, doctor.availability, doctor.phone]
                    .filter(Boolean)
                    .join(" · ") || "No practice details yet"}
                </p>
                {!doctor.isActive && <p className="inactive-label">Unavailable</p>}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
