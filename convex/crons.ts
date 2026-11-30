import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "send appointment reminders",
  { minutes: 15 },
  internal.notifications.sendAppointmentReminders,
  {},
);

export default crons;
