import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { formatAppointmentDate } from "../lib/ui";

const entityFilters = [
  ["all", "All"],
  ["user", "Accounts"],
  ["session", "Sessions"],
  ["appointment", "Appointments"],
  ["assignment", "Assignments"],
  ["medical_record", "Records"],
  ["prescription", "Prescriptions"],
  ["message", "Messages"],
  ["patient_profile", "Patient profiles"],
  ["doctor_profile", "Doctor profiles"],
] as const;

type EntityFilter = (typeof entityFilters)[number][0];

export function AuditLogPanel() {
  const [entityType, setEntityType] = useState<EntityFilter>("all");
  const [search, setSearch] = useState("");
  const logs = useQuery(
    api.auditLogs.getAuditLogs,
    entityType === "all" ? {} : { entityType },
  );
  const needle = search.trim().toLowerCase();
  const shown = logs?.filter((log) =>
    [log.action, log.actorName, log.patientName ?? "", log.details ?? ""].some(
      (value) => value.toLowerCase().includes(needle),
    ),
  );

  return (
    <section className="appointments-panel" aria-labelledby="audit-heading">
      <div className="directory-heading">
        <div>
          <p className="eyebrow">ADMIN ONLY · APPEND-ONLY</p>
          <h2 id="audit-heading">Audit log</h2>
        </div>
        <span className="user-count">
          {logs === undefined ? "…" : `${shown?.length} of latest ${logs.length}`}
        </span>
      </div>
      <label className="search-field">
        <span className="visually-hidden">Search audit log</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search action, person, or details"
        />
      </label>
      <div className="role-filters" aria-label="Filter audit log">
        {entityFilters.map(([filter, label]) => (
          <button
            key={filter}
            type="button"
            className={`filter-button${entityType === filter ? " active" : ""}`}
            aria-pressed={entityType === filter}
            onClick={() => setEntityType(filter)}
          >
            {label}
          </button>
        ))}
      </div>
      {logs === undefined ? (
        <p className="empty-state">Loading audit log…</p>
      ) : shown?.length === 0 ? (
        <p className="empty-state">No audit entries match.</p>
      ) : (
        <div className="audit-table-wrap">
          <table className="audit-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">Action</th>
                <th scope="col">Patient</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {shown?.map((log) => (
                <tr key={log._id}>
                  <td>{formatAppointmentDate(log.createdAt)}</td>
                  <td>
                    {log.actorName}
                    <span className="audit-role">{log.actorRole}</span>
                  </td>
                  <td>
                    <code>{log.action}</code>
                  </td>
                  <td>{log.patientName ?? "—"}</td>
                  <td>{log.details ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
