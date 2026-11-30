import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

/**
 * For doctors: choose one of the patients on their care team. For patients:
 * always their own chart. Opening another person's chart writes an audit entry.
 */
export function usePatientSelection(currentUser: {
  _id: Id<"users">;
  role: "admin" | "doctor" | "patient";
}) {
  const isDoctor = currentUser.role === "doctor";
  const patients = useQuery(api.medicalRecords.getMyPatients, isDoctor ? {} : "skip");
  const [chosen, setChosen] = useState<Id<"users"> | "">("");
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
