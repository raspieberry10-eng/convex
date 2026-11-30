import { useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

/**
 * For doctors: choose one of their assigned patients. For patients: always
 * their own chart. The chosen patient is owned by the dashboard so it carries
 * across the My patients, Records, and Prescriptions tabs. Opening another
 * person's chart writes an audit entry.
 */
export function usePatientSelection(
  currentUser: { _id: Id<"users">; role: "admin" | "doctor" | "patient" },
  chosen: Id<"users"> | "",
  setChosen: (id: Id<"users">) => void,
) {
  const isDoctor = currentUser.role === "doctor";
  const patients = useQuery(
    api.medicalRecords.getMyPatients,
    isDoctor ? {} : "skip",
  );
  const recordAccess = useMutation(api.auditLogs.recordAccess);

  const patientId: Id<"users"> | "" = isDoctor
    ? patients?.some((patient) => patient._id === chosen)
      ? chosen
      : (patients?.[0]?._id ?? "")
    : currentUser._id;

  useEffect(() => {
    if (isDoctor && patientId) {
      // Best effort: a failed log write shouldn't block the chart.
      recordAccess({ kind: "patient_chart", patientId }).catch(() => {});
    }
  }, [isDoctor, patientId, recordAccess]);

  return { isDoctor, patients, patientId, setPatientId: setChosen };
}
