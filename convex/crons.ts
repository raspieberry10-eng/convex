import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "send appointment reminders",
  { minutes: 15 },
  internal.notifications.sendAppointmentReminders,
  {},
);

crons.interval(
  "purge expired session device labels",
  { hours: 6 },
  internal.sessions.purgeExpiredDevices,
  {},
);

export default crons;
