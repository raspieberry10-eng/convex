import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { revokeAllSessionsForUser } from "./lib/sessions";
import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";

/**
 * Demo data for development. Run with:
 *   npx convex run seed:seedAll
 *   npx convex run seed:clearSeed   (removes only seeded data)
 *
 * All people are fictional and use the reserved `example.test` domain. Every
 * seeded account can sign in with its email and DEMO_PASSWORD. These are
 * development-only credentials: never run this on a production deployment.
 */

const SEED_DOMAIN = "@example.test";
const DEMO_PASSWORD = "CareflowDemo#2026";
const LOGIN_BATCH = 10;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const COUNTS = {
  admins: 2,
  doctors: 10,
  patients: 100,
  assignments: 100,
  appointments: 200,
  medicalRecords: 200,
  prescriptions: 100,
  messages: 300,
  notifications: 200,
  auditLogs: 500,
};

const firstNames = [
  "Aisha", "Omar", "Sara", "Bilal", "Fatima", "Hassan", "Zara", "Ali",
  "Maya", "Daniel", "Noor", "Yusuf", "Leila", "Adam", "Hana", "Ibrahim",
  "Sofia", "Kareem", "Amira", "Samuel", "Layla", "Tariq", "Elena", "Rayan",
  "Mariam",
];
const lastNames = [
  "Khan", "Ahmed", "Rahman", "Patel", "Hughes", "Malik", "Chen", "Hussain",
  "Garcia", "Iqbal", "Novak", "Siddiqui", "Okafor", "Qureshi", "Larsen",
  "Butt", "Moreno", "Sheikh", "Tanaka", "Rizvi",
];
const specialties = [
  "Cardiology", "Dermatology", "Family Medicine", "Pediatrics", "Neurology",
  "Orthopedics", "Endocrinology", "Gastroenterology", "Psychiatry",
  "Pulmonology",
];
const visitReasons = [
  "Annual check-up", "Follow-up visit", "Persistent cough", "Back pain",
  "Skin rash", "Blood pressure review", "Headaches", "Diabetes management",
  "Joint pain", "Fatigue", "Allergy review", "Vaccination",
];
const diagnoses = [
  "Hypertension, stage 1", "Type 2 diabetes mellitus", "Seasonal allergic rhinitis",
  "Acute bronchitis", "Lower back strain", "Migraine without aura",
  "Iron-deficiency anemia", "Atopic dermatitis", "Vitamin D deficiency",
  "Gastroesophageal reflux",
];
const medications: [string, string, string][] = [
  ["Amoxicillin", "500 mg", "Three times daily"],
  ["Lisinopril", "10 mg", "Once daily"],
  ["Metformin", "500 mg", "Twice daily with meals"],
  ["Cetirizine", "10 mg", "Once daily"],
  ["Ibuprofen", "400 mg", "Every 8 hours as needed"],
  ["Omeprazole", "20 mg", "Once daily before breakfast"],
  ["Atorvastatin", "20 mg", "Once daily at night"],
  ["Vitamin D3", "1000 IU", "Once daily"],
  ["Salbutamol inhaler", "100 mcg", "2 puffs as needed"],
  ["Ferrous sulfate", "325 mg", "Once daily"],
];
const recordTypes: Doc<"medicalRecords">["recordType"][] = [
  "visit_note", "diagnosis", "lab_result", "immunization", "procedure",
];
const patientMessages = [
  "Hello doctor, I have a question about my medication.",
  "My symptoms have improved since the last visit.",
  "Should I continue the prescription after it runs out?",
  "Can I take this with my other medicines?",
  "Thank you for seeing me today.",
];
const doctorMessages = [
  "Thanks for the update. Keep taking it as prescribed.",
  "Please book a follow-up in two weeks.",
  "Your lab results look normal.",
  "Let me know if the side effects continue.",
  "Remember to take it with food.",
];
const bloodTypes = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const allergyOptions = ["Penicillin", "Peanuts", "Latex", "Dust mites", "Sulfa drugs"];

/** Small deterministic PRNG so every run produces the same data set. */
function makeRandom(seed: number) {
  let state = seed;
  return {
    next() {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    },
    pick<T>(items: readonly T[]): T {
      return items[Math.floor(this.next() * items.length)];
    },
  };
}

async function findSeedMarker(ctx: MutationCtx) {
  return await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", `admin1${SEED_DOMAIN}`))
    .first();
}

export const seedAll = internalMutation({
  args: {},
  returns: v.union(
    v.object({ status: v.literal("already_seeded") }),
    v.object({
      status: v.literal("seeded"),
      counts: v.record(v.string(), v.number()),
    }),
  ),
  handler: async (ctx) => {
    if (await findSeedMarker(ctx)) {
      return { status: "already_seeded" as const };
    }

    const random = makeRandom(42);
    const now = Date.now();
    // Appointments sit on whole hours so the seeded schedule looks realistic.
    const today9am = Math.floor(now / DAY) * DAY + 9 * HOUR;
    const personName = (index: number) =>
      `${firstNames[index % firstNames.length]} ${lastNames[Math.floor(index / firstNames.length + index) % lastNames.length]}`;

    // --- People -----------------------------------------------------------
    const admins: Id<"users">[] = [];
    for (let i = 1; i <= COUNTS.admins; i++) {
      admins.push(
        await ctx.db.insert("users", {
          name: `Admin ${personName(i + 200)}`,
          email: `admin${i}${SEED_DOMAIN}`,
          role: "admin",
          isActive: true,
        }),
      );
    }

    const doctors: { id: Id<"users">; name: string }[] = [];
    for (let i = 0; i < COUNTS.doctors; i++) {
      const name = personName(i + 100);
      const id = await ctx.db.insert("users", {
        name,
        email: `doctor${i + 1}${SEED_DOMAIN}`,
        role: "doctor",
        isActive: true,
      });
      await ctx.db.insert("doctorProfiles", {
        userId: id,
        specialty: specialties[i % specialties.length],
        licenseNumber: `LIC-${String(10_000 + i * 137).padStart(6, "0")}`,
        phone: `+1-555-01${String(i).padStart(2, "0")}`,
        availability: i % 2 === 0 ? "Mon–Fri, 9am–5pm" : "Tue–Sat, 10am–6pm",
        bio: `${specialties[i % specialties.length]} specialist with ${5 + i} years of experience.`,
        updatedAt: now,
      });
      doctors.push({ id, name });
    }

    const patients: { id: Id<"users">; name: string }[] = [];
    for (let i = 0; i < COUNTS.patients; i++) {
      const name = personName(i);
      const id = await ctx.db.insert("users", {
        name,
        email: `patient${i + 1}${SEED_DOMAIN}`,
        role: "patient",
        // A few suspended accounts make the admin filters meaningful.
        isActive: i % 25 !== 24,
      });
      const birthYear = 1950 + Math.floor(random.next() * 55);
      await ctx.db.insert("patientProfiles", {
        userId: id,
        dateOfBirth: `${birthYear}-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
        gender: random.pick(["Female", "Male", "Prefer not to say"]),
        phone: `+1-555-${String(1000 + i).padStart(4, "0")}`,
        address: `${10 + i} Example Street, Testville`,
        bloodType: random.pick(bloodTypes),
        allergies: i % 3 === 0 ? random.pick(allergyOptions) : undefined,
        chronicConditions: i % 4 === 0 ? random.pick(diagnoses) : undefined,
        emergencyContactName: personName(i + 300),
        emergencyContactPhone: `+1-555-${String(5000 + i).padStart(4, "0")}`,
        updatedAt: now,
      });
      patients.push({ id, name });
    }

    // Patient i's primary doctor is doctor i % 10.
    const doctorOf = (patientIndex: number) =>
      doctors[patientIndex % doctors.length];

    // --- Doctor-patient assignments ----------------------------------------
    for (let i = 0; i < COUNTS.assignments; i++) {
      await ctx.db.insert("doctorPatientAssignments", {
        doctorId: doctorOf(i).id,
        patientId: patients[i].id,
        assignedAt: now - (60 - (i % 60)) * DAY,
      });
    }

    // --- Appointments --------------------------------------------------------
    // Appointment j: patient j % 100 with their doctor, on day (j / 10 - 10)
    // relative to today. Each doctor gets one slot per day, each patient two
    // different days, so nothing overlaps.
    const auditEntries: Omit<Doc<"auditLogs">, "_id" | "_creationTime">[] = [];
    const appointments: {
      id: Id<"appointments">;
      patientIndex: number;
      scheduledAt: number;
      status: Doc<"appointments">["status"];
    }[] = [];
    for (let j = 0; j < COUNTS.appointments; j++) {
      const patientIndex = j % patients.length;
      const dayOffset = Math.floor(j / 10) - 10;
      const scheduledAt = today9am + dayOffset * DAY + (patientIndex % 8) * HOUR;
      const isPast = scheduledAt < now;
      const status: Doc<"appointments">["status"] = isPast
        ? j % 9 === 0
          ? "cancelled"
          : "completed"
        : j % 13 === 0
          ? "cancelled"
          : "scheduled";
      const id = await ctx.db.insert("appointments", {
        patientId: patients[patientIndex].id,
        doctorId: doctorOf(patientIndex).id,
        scheduledAt,
        reason: random.pick(visitReasons),
        status,
      });
      appointments.push({ id, patientIndex, scheduledAt, status });
      auditEntries.push({
        actorId: patients[patientIndex].id,
        actorRole: "patient",
        action: "appointment.created",
        entityType: "appointment",
        entityId: id,
        patientId: patients[patientIndex].id,
        createdAt: scheduledAt - 7 * DAY,
      });
    }

    // --- Medical records ------------------------------------------------------
    const pastAppointments = appointments.filter((a) => a.status === "completed");
    const records: { id: Id<"medicalRecords">; patientIndex: number }[] = [];
    for (let k = 0; k < COUNTS.medicalRecords; k++) {
      const patientIndex = k % patients.length;
      const linked = pastAppointments.find((a) => a.patientIndex === patientIndex);
      const recordType = recordTypes[k % recordTypes.length];
      const diagnosis = random.pick(diagnoses);
      const createdAt = linked
        ? linked.scheduledAt + HOUR
        : now - (20 + (k % 40)) * DAY;
      const id = await ctx.db.insert("medicalRecords", {
        patientId: patients[patientIndex].id,
        doctorId: doctorOf(patientIndex).id,
        appointmentId: k < patients.length ? linked?.id : undefined,
        recordType,
        title:
          recordType === "lab_result"
            ? "Complete blood count"
            : recordType === "immunization"
              ? "Influenza vaccine"
              : recordType === "procedure"
                ? "Minor wound care"
                : recordType === "diagnosis"
                  ? diagnosis
                  : "Routine consultation",
        diagnosis: recordType === "diagnosis" || recordType === "visit_note" ? diagnosis : undefined,
        notes: `Patient seen for ${random.pick(visitReasons).toLowerCase()}. Vitals within normal limits. Plan discussed with patient; follow up as needed.`,
        createdAt,
        updatedAt: createdAt,
      });
      records.push({ id, patientIndex });
      auditEntries.push({
        actorId: doctorOf(patientIndex).id,
        actorRole: "doctor",
        action: "medical_record.created",
        entityType: "medical_record",
        entityId: id,
        patientId: patients[patientIndex].id,
        details: `Type: ${recordType}`,
        createdAt,
      });
    }

    // --- Prescriptions -------------------------------------------------------
    for (let p = 0; p < COUNTS.prescriptions; p++) {
      const patientIndex = p % patients.length;
      const [medication, dosage, frequency] = medications[p % medications.length];
      const createdAt = now - (1 + (p % 45)) * DAY;
      const id = await ctx.db.insert("prescriptions", {
        patientId: patients[patientIndex].id,
        doctorId: doctorOf(patientIndex).id,
        medicalRecordId: records.find((r) => r.patientIndex === patientIndex)?.id,
        medication,
        dosage,
        frequency,
        durationDays: [7, 14, 30, 90][p % 4],
        instructions: p % 2 === 0 ? "Take with water. Do not skip doses." : undefined,
        status: p % 5 === 0 ? "completed" : p % 7 === 0 ? "discontinued" : "active",
        createdAt,
        updatedAt: createdAt,
      });
      auditEntries.push({
        actorId: doctorOf(patientIndex).id,
        actorRole: "doctor",
        action: "prescription.created",
        entityType: "prescription",
        entityId: id,
        patientId: patients[patientIndex].id,
        details: `Medication: ${medication}`,
        createdAt,
      });
    }

    // --- Messages (3 per patient with their doctor) --------------------------
    for (let m = 0; m < COUNTS.messages; m++) {
      const patientIndex = Math.floor(m / 3) % patients.length;
      const fromPatient = m % 3 !== 1;
      const patient = patients[patientIndex].id;
      const doctor = doctorOf(patientIndex).id;
      await ctx.db.insert("messages", {
        senderId: fromPatient ? patient : doctor,
        recipientId: fromPatient ? doctor : patient,
        body: fromPatient ? random.pick(patientMessages) : random.pick(doctorMessages),
        createdAt: now - (patientIndex % 30) * DAY - (3 - (m % 3)) * HOUR,
      });
    }

    // --- Notifications -------------------------------------------------------
    const notificationTemplates: {
      type: Doc<"notifications">["type"];
      title: string;
      body: string;
    }[] = [
      { type: "appointment", title: "Upcoming appointment", body: "Reminder: you have a visit tomorrow." },
      { type: "message", title: "New message", body: "Your doctor sent you a message." },
      { type: "medical_record", title: "New medical record", body: "A new record was added to your chart." },
      { type: "prescription", title: "New prescription", body: "A new prescription was issued for you." },
    ];
    for (let n = 0; n < COUNTS.notifications; n++) {
      // 150 for patients, 50 for doctors.
      const forDoctor = n >= 150;
      const template = notificationTemplates[n % notificationTemplates.length];
      await ctx.db.insert("notifications", {
        userId: forDoctor ? doctors[n % doctors.length].id : patients[n % patients.length].id,
        type: forDoctor ? "appointment" : template.type,
        title: forDoctor ? "New appointment" : template.title,
        body: forDoctor ? "A patient booked a visit with you." : template.body,
        isRead: n % 3 === 0,
        createdAt: now - (n % 20) * DAY - (n % 24) * HOUR,
      });
    }

    // --- Audit logs ---------------------------------------------------------
    // 500 = 200 appointments + 200 records + 100 prescriptions, logged above.
    for (const entry of auditEntries.slice(0, COUNTS.auditLogs)) {
      await ctx.db.insert("auditLogs", entry);
    }
    for (let a = auditEntries.length; a < COUNTS.auditLogs; a++) {
      await ctx.db.insert("auditLogs", {
        actorId: admins[a % admins.length],
        actorRole: "admin",
        action: "user.updated",
        entityType: "user",
        entityId: patients[a % patients.length].id,
        details: "Seeded account review",
        createdAt: now - (a % 30) * DAY,
      });
    }

    // Password hashing is CPU-heavy, so logins are created in later batches.
    await ctx.scheduler.runAfter(0, internal.seed.createSeedLogins, {
      startIndex: 0,
    });

    return {
      status: "seeded" as const,
      counts: { ...COUNTS },
    };
  },
});

function seedEmails() {
  const emails: string[] = [];
  for (let i = 1; i <= COUNTS.admins; i++) emails.push(`admin${i}${SEED_DOMAIN}`);
  for (let i = 1; i <= COUNTS.doctors; i++) emails.push(`doctor${i}${SEED_DOMAIN}`);
  for (let i = 1; i <= COUNTS.patients; i++) emails.push(`patient${i}${SEED_DOMAIN}`);
  return emails;
}

/**
 * Gives seeded accounts a login (username = email, password = DEMO_PASSWORD),
 * LOGIN_BATCH accounts per run, scheduling itself until done. Skips accounts
 * that already have a username, so it's safe to re-run:
 *   npx convex run seed:createSeedLogins '{"startIndex": 0}'
 */
export const createSeedLogins = internalMutation({
  args: { startIndex: v.number() },
  returns: v.null(),
  handler: async (ctx, { startIndex }) => {
    const emails = seedEmails();
    const batch = emails.slice(startIndex, startIndex + LOGIN_BATCH);

    for (const email of batch) {
      const user = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", email))
        .first();
      if (!user) {
        continue;
      }
      const existing = await ctx.runQuery(
        components.authUsername.public.getUsername,
        { userId: user._id },
      );
      if (existing !== null) {
        continue;
      }

      const usernameResult = await ctx.runMutation(
        components.authUsername.public.setUsername,
        { userId: user._id, username: email },
      );
      if (!usernameResult.success) {
        throw new Error(`Could not set username for ${email}: ${usernameResult.userError.error}`);
      }
      const passwordResult = await ctx.runMutation(
        components.authPassword.public._internal_dangerous_setPassword,
        {
          userId: user._id,
          password: DEMO_PASSWORD,
          minimumLength: DEFAULT_MIN_PASSWORD_LENGTH,
        },
      );
      if (!passwordResult.success) {
        throw new Error(`Could not set password for ${email}: ${passwordResult.userError.error}`);
      }
    }

    if (startIndex + LOGIN_BATCH < emails.length) {
      await ctx.scheduler.runAfter(0, internal.seed.createSeedLogins, {
        startIndex: startIndex + LOGIN_BATCH,
      });
    }
    return null;
  },
});

/** Deletes every row that belongs to a seeded (`@example.test`) account. */
export const clearSeed = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const seedUsers: Id<"users">[] = [];
    for (const role of ["admin", "doctor", "patient"] as const) {
      for await (const user of ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", role))) {
        if (user.email?.endsWith(SEED_DOMAIN)) {
          seedUsers.push(user._id);
        }
      }
    }

    let deleted = 0;
    const remove = async (id: Id<
      | "users"
      | "patientProfiles"
      | "doctorProfiles"
      | "doctorPatientAssignments"
      | "appointments"
      | "medicalRecords"
      | "prescriptions"
      | "messages"
      | "notifications"
      | "auditLogs"
    >) => {
      await ctx.db.delete(id);
      deleted += 1;
    };

    for (const userId of seedUsers) {
      const byUser = (table: "patientProfiles" | "doctorProfiles") =>
        ctx.db.query(table).withIndex("by_userId", (q) => q.eq("userId", userId)).take(10);
      for (const row of await byUser("patientProfiles")) await remove(row._id);
      for (const row of await byUser("doctorProfiles")) await remove(row._id);

      for (const row of await ctx.db
        .query("doctorPatientAssignments")
        .withIndex("by_patientId", (q) => q.eq("patientId", userId))
        .take(100)) await remove(row._id);
      for (const row of await ctx.db
        .query("appointments")
        .withIndex("by_patientId", (q) => q.eq("patientId", userId))
        .take(500)) await remove(row._id);
      for (const row of await ctx.db
        .query("medicalRecords")
        .withIndex("by_patientId_and_createdAt", (q) => q.eq("patientId", userId))
        .take(500)) await remove(row._id);
      for (const row of await ctx.db
        .query("prescriptions")
        .withIndex("by_patientId_and_createdAt", (q) => q.eq("patientId", userId))
        .take(500)) await remove(row._id);
      for (const row of await ctx.db
        .query("messages")
        .withIndex("by_senderId_and_createdAt", (q) => q.eq("senderId", userId))
        .take(500)) await remove(row._id);
      for (const row of await ctx.db
        .query("notifications")
        .withIndex("by_userId_and_createdAt", (q) => q.eq("userId", userId))
        .take(500)) await remove(row._id);
      for (const row of await ctx.db
        .query("auditLogs")
        .withIndex("by_actorId_and_createdAt", (q) => q.eq("actorId", userId))
        .take(1000)) await remove(row._id);
    }
    for (const userId of seedUsers) {
      // End any open sessions before the account disappears.
      await revokeAllSessionsForUser(ctx, userId);
      // Free the email-as-username so a fresh seed can reuse it.
      await ctx.runMutation(components.authUsername.public.deleteUsername, {
        userId,
      });
      await remove(userId);
    }
    return deleted;
  },
});
