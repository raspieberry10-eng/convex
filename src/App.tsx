import { useEffect, useState, type FormEvent } from "react";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useMutation,
  useQuery,
} from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from "@convex-dev/auth/methods/username-password/react";
import { api } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import "./App.css";
import {
  actionErrorMessage,
  formatMessageDate,
  toLocalDateTimeInput,
  IDLE_NOTICE_KEY,
} from "./lib/ui";
import { ProfileEditor } from "./features/ProfileEditor";
import { RecordsPanel } from "./features/RecordsPanel";
import { PrescriptionsPanel } from "./features/PrescriptionsPanel";
import { NotificationsPanel } from "./features/NotificationsPanel";
import { AuditLogPanel } from "./features/AuditLogPanel";
import { CreateAccountForm } from "./features/CreateAccountForm";
import { ChangePasswordForm } from "./features/ChangePasswordForm";
import { AssignmentsPanel } from "./features/AssignmentsPanel";
import { MyDoctorsList, MyPatientsPanel } from "./features/MyPatientsPanel";
import { MySessions, UserSessionsAdmin } from "./features/SessionsPanel";
import { IdleSignOut } from "./features/IdleSignOut";

type AppRole = "admin" | "doctor" | "patient";
type AppointmentStatus = "scheduled" | "completed" | "cancelled";
type MessageRole = "doctor" | "patient";
type MessageRecord = Doc<"messages"> & {
  senderName: string;
  senderRole: AppRole;
  recipientName: string;
  recipientRole: AppRole;
};
type Section =
  | "appointments"
  | "patients"
  | "assignments"
  | "records"
  | "prescriptions"
  | "messages"
  | "notifications"
  | "profile"
  | "people"
  | "audit";

const sectionCopy: Record<
  Section,
  { label: string; title: string; description: string }
> = {
  appointments: {
    label: "Appointments",
    title: "Appointments",
    description: "Schedule visits and keep every appointment on track.",
  },
  patients: {
    label: "My patients",
    title: "My patients",
    description: "Patients assigned to your care.",
  },
  assignments: {
    label: "Assignments",
    title: "Doctor assignments",
    description: "Decide which doctors care for which patients.",
  },
  records: {
    label: "Records",
    title: "Medical records",
    description: "Clinical notes, diagnoses, and results in one chart.",
  },
  prescriptions: {
    label: "Prescriptions",
    title: "Prescriptions",
    description: "Issue, track, and review medications.",
  },
  messages: {
    label: "Messages",
    title: "Messages",
    description: "Chat privately with doctors and patients.",
  },
  notifications: {
    label: "Notifications",
    title: "Notifications",
    description: "Updates about your visits, records, and messages.",
  },
  profile: {
    label: "Profile",
    title: "My profile",
    description: "Keep your details up to date.",
  },
  people: {
    label: "People",
    title: "People directory",
    description: "Manage workspace accounts, profiles, and access.",
  },
  audit: {
    label: "Audit log",
    title: "Audit log",
    description: "Every sensitive change and access, in order.",
  },
};

function sectionsForRole(role: AppRole): Section[] {
  if (role === "admin") {
    return [
      "appointments",
      "people",
      "assignments",
      "messages",
      "notifications",
      "audit",
      "profile",
    ];
  }
  if (role === "doctor") {
    return [
      "appointments",
      "patients",
      "records",
      "prescriptions",
      "messages",
      "notifications",
      "profile",
    ];
  }
  return [
    "appointments",
    "records",
    "prescriptions",
    "messages",
    "notifications",
    "profile",
  ];
}

type MessageContact = {
  _id: Id<"users">;
  name: string;
  role: MessageRole;
};

function conversationId(firstUserId: string, secondUserId: string) {
  return [firstUserId, secondUserId].sort().join(":");
}

function authErrorMessage(code: string) {
  switch (code) {
    case "USERNAME_TAKEN":
      return "An account with that email already exists.";
    case "USER_NOT_FOUND":
    case "INVALID_CREDENTIALS":
      return "Email/username or password is incorrect.";
    case "USERNAME_TOO_SHORT":
      return "Username is too short.";
    case "USERNAME_TOO_LONG":
      return "Username is too long.";
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return "Username contains invalid characters.";
    case "PASSWORD_TOO_SHORT":
      return "Password must be at least 8 characters.";
    case "PASSWORD_TOO_LONG":
      return "Password is too long.";
    case "PASSWORD_TOO_COMMON":
      return "Choose a less common password.";
    case "RATE_LIMITED":
      return "Too many attempts. Please wait and try again.";
    default:
      return "Authentication failed. Please try again.";
  }
}

function formatTime(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

function startOfDay(timestamp: number) {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Splits appointments into Upcoming (today onward, soonest first) and Past
 * (most recent first), each grouped by calendar day.
 */
function groupAppointments<T extends { _id: string; scheduledAt: number }>(
  appointments: T[],
  now: number,
) {
  const today = startOfDay(now || Date.now());
  const dayLabel = (dayStart: number) => {
    const diff = Math.round((dayStart - today) / 86_400_000);
    const date = new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(new Date(dayStart));
    if (diff === 0) return `Today · ${date}`;
    if (diff === 1) return `Tomorrow · ${date}`;
    if (diff === -1) return `Yesterday · ${date}`;
    return date;
  };
  const bucket = (label: string, items: T[], ascending: boolean) => {
    const sorted = [...items].sort((a, b) =>
      ascending ? a.scheduledAt - b.scheduledAt : b.scheduledAt - a.scheduledAt,
    );
    const days: { key: string; label: string; items: T[] }[] = [];
    for (const item of sorted) {
      const dayStart = startOfDay(item.scheduledAt);
      const key = String(dayStart);
      let day = days[days.length - 1];
      if (!day || day.key !== key) {
        day = { key, label: dayLabel(dayStart), items: [] };
        days.push(day);
      }
      // Within a day, always read top-to-bottom by time.
      day.items.push(item);
      day.items.sort((a, b) => a.scheduledAt - b.scheduledAt);
    }
    return { label, count: items.length, days };
  };
  return [
    bucket(
      "Upcoming",
      appointments.filter((a) => a.scheduledAt >= today),
      true,
    ),
    bucket(
      "Past",
      appointments.filter((a) => a.scheduledAt < today),
      false,
    ),
  ].filter((group) => group.count > 0);
}

function App() {
  return (
    <>
      <AuthLoading>
        <div className="auth-loading">Loading your secure workspace…</div>
      </AuthLoading>
      <Unauthenticated>
        <SignInScreen />
      </Unauthenticated>
      <Authenticated>
        <Dashboard />
      </Authenticated>
    </>
  );
}

function SignInScreen() {
  const { signIn, pending: signInPending } = useSignInWithUsernamePassword(
    api.auth,
  );
  const { signUp, pending: signUpPending } = useSignUpWithUsernamePassword(
    api.auth,
  );
  const setOwnProfile = useMutation(api.users.setOwnProfile);
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [idleNotice] = useState(() => {
    try {
      const flagged = window.sessionStorage.getItem(IDLE_NOTICE_KEY) === "1";
      window.sessionStorage.removeItem(IDLE_NOTICE_KEY);
      return flagged;
    } catch {
      return false;
    }
  });
  const pending = signInPending || signUpPending;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (mode === "signIn") {
      try {
        const result = await signIn({ username: username.trim(), password });
        if (result.status !== "complete") {
          setError(authErrorMessage(result.userError.error));
        }
      } catch (signInError) {
        // The server rejects sign-ins for suspended accounts.
        setError(actionErrorMessage(signInError, "Sign-in failed. Please try again."));
      }
      return;
    }

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    if (!trimmedName || !normalizedEmail) {
      setError("Enter your name and email.");
      return;
    }

    const result = await signUp({
      username: normalizedEmail,
      password,
    });
    if (result.status !== "complete") {
      setError(authErrorMessage(result.userError.error));
      return;
    }

    try {
      await setOwnProfile({ name: trimmedName, email: normalizedEmail });
    } catch (profileError) {
      setError(
        actionErrorMessage(
          profileError,
          "Account created. Please complete your profile.",
        ),
      );
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-heading">
        <p className="eyebrow">CAREFLOW · SECURE ACCESS</p>
        <h1 id="auth-heading">
          {mode === "signIn" ? "Welcome back" : "Create your account"}
        </h1>
        <p>
          {mode === "signIn"
            ? "Sign in with your email or existing username."
            : "New accounts start with patient access. An administrator can assign other roles."}
        </p>
        {idleNotice && mode === "signIn" && (
          <p className="form-message success-message" role="status">
            You were signed out after a period of inactivity.
          </p>
        )}
        <form className="user-form" onSubmit={handleSubmit}>
          {mode === "signUp" ? (
            <>
              <label className="form-field">
                <span>Full name</span>
                <input
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={pending}
                />
              </label>
              <label className="form-field">
                <span>Email</span>
                <input
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={pending}
                />
              </label>
            </>
          ) : (
            <label className="form-field">
              <span>Email or username</span>
              <input
                autoComplete="username"
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={pending}
              />
            </label>
          )}
          <label className="form-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete={
                mode === "signIn" ? "current-password" : "new-password"
              }
              minLength={
                mode === "signUp" ? DEFAULT_MIN_PASSWORD_LENGTH : undefined
              }
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={pending}
            />
          </label>
          {error && (
            <p className="form-message error-message" role="alert">
              {error}
            </p>
          )}
          <button className="submit-button" type="submit" disabled={pending}>
            {pending
              ? "Please wait…"
              : mode === "signIn"
                ? "Sign in"
                : "Create account"}
          </button>
        </form>
        <p className="auth-switch">
          {mode === "signIn" ? "New to Careflow?" : "Already have an account?"}{" "}
          <button
            type="button"
            className="inline-link"
            onClick={() => {
              setMode(mode === "signIn" ? "signUp" : "signIn");
              setError("");
            }}
          >
            {mode === "signIn" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </section>
    </main>
  );
}

function ProfileSetup({ name, email }: { name: string; email: string }) {
  const setOwnProfile = useMutation(api.users.setOwnProfile);
  const [displayName, setDisplayName] = useState(name);
  const [contactEmail, setContactEmail] = useState(email);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await setOwnProfile({ name: displayName, email: contactEmail });
    } catch (saveError) {
      setError(actionErrorMessage(saveError, "Could not save your profile."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="profile-setup-heading">
        <p className="eyebrow">FIRST-TIME SETUP</p>
        <h1 id="profile-setup-heading">Complete your profile</h1>
        <p>Your profile is needed before you can use the appointment system.</p>
        <form className="user-form" onSubmit={handleSubmit}>
          <label className="form-field">
            <span>Full name</span>
            <input
              autoComplete="name"
              required
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Contact email</span>
            <input
              type="email"
              autoComplete="email"
              required
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
            />
          </label>
          {error && (
            <p className="form-message error-message" role="alert">
              {error}
            </p>
          )}
          <button className="submit-button" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save profile"}
          </button>
        </form>
      </section>
    </main>
  );
}

function Dashboard() {
  const [activeSection, setActiveSection] = useState<Section>("appointments");
  // The patient a doctor is working on, shared by My patients, Records, and
  // Prescriptions so switching tabs keeps the same chart open.
  const [chartPatientId, setChartPatientId] = useState<Id<"users"> | "">("");
  const currentUser = useQuery(api.users.currentUser, {});
  const isActive = currentUser?.isActive === true;
  const isAdmin = currentUser?.role === "admin";
  const isDoctor = currentUser?.role === "doctor";
  const isPatient = currentUser?.role === "patient";
  const users = useQuery(api.users.getUsers, isAdmin ? {} : "skip");
  const appointments = useQuery(
    api.appointments.getAppointments,
    isActive ? {} : "skip",
  );
  const messages = useQuery(
    api.messages.getMessages,
    isActive && activeSection === "messages" ? {} : "skip",
  );
  const messageContacts = useQuery(
    api.messages.getContacts,
    isActive && activeSection === "messages" && !isAdmin ? {} : "skip",
  );
  const bookingOptions = useQuery(
    api.appointments.getBookingOptions,
    isActive ? {} : "skip",
  );
  const unreadCount = useQuery(
    api.notifications.getUnreadCount,
    isActive ? {} : "skip",
  );
  const recordAccess = useMutation(api.auditLogs.recordAccess);
  const registerCurrentDevice = useMutation(
    api.sessions.registerCurrentDevice,
  );
  const bootstrapStatus = useQuery(
    api.users.getBootstrapStatus,
    isActive ? {} : "skip",
  );
  const updateUser = useMutation(api.users.updateUser);
  const createAppointment = useMutation(api.appointments.createAppointment);
  const updateAppointment = useMutation(api.appointments.updateAppointment);
  const deleteAppointment = useMutation(api.appointments.deleteAppointment);
  const bootstrapAdmin = useMutation(api.users.bootstrapAdmin);
  const { signOut } = useAuthActions();
  const [now, setNow] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("patient");
  const [isUserActive, setIsUserActive] = useState(true);
  const [editingUserId, setEditingUserId] = useState<Id<"users"> | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | AppRole>("all");
  const [patientId, setPatientId] = useState<Id<"users"> | "">("");
  const [doctorId, setDoctorId] = useState<Id<"users"> | "">("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [reason, setReason] = useState("");
  const [appointmentStatus, setAppointmentStatus] =
    useState<AppointmentStatus>("scheduled");
  const [editingAppointmentId, setEditingAppointmentId] =
    useState<Id<"appointments"> | null>(null);
  const [appointmentSearch, setAppointmentSearch] = useState("");
  const [appointmentFilter, setAppointmentFilter] = useState<
    "all" | AppointmentStatus
  >("all");
  const [deletingAppointmentId, setDeletingAppointmentId] =
    useState<Id<"appointments"> | null>(null);
  const [updatingAppointmentId, setUpdatingAppointmentId] =
    useState<Id<"appointments"> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<Id<"users"> | null>(
    null,
  );
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (isActive) {
      registerCurrentDevice({ userAgent: navigator.userAgent }).catch(() => {});
    }
  }, [isActive, registerCurrentDevice]);

  // Admin review of private messages is logged each time the view opens.
  useEffect(() => {
    if (isAdmin && activeSection === "messages") {
      recordAccess({ kind: "message_review" }).catch(() => {});
    }
  }, [isAdmin, activeSection, recordAccess]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    const initialUpdate = window.setTimeout(() => setNow(Date.now()), 0);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(initialUpdate);
    };
  }, []);

  const activeUsers = users?.filter((user) => user.isActive) ?? [];
  const patients = bookingOptions?.patients ?? [];
  const doctors = bookingOptions?.doctors ?? [];
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredUsers = users?.filter(
    (user) =>
      (roleFilter === "all" || user.role === roleFilter) &&
      [user.name ?? "", user.email ?? "", user.role].some((value) =>
        value.toLowerCase().includes(normalizedSearch),
      ),
  );
  const patientCount =
    users?.filter((user) => user.role === "patient").length ?? 0;
  const doctorCount =
    users?.filter((user) => user.role === "doctor").length ?? 0;
  const adminCount = users?.filter((user) => user.role === "admin").length ?? 0;
  const upcomingCount =
    appointments?.filter(
      (appointment) =>
        appointment.status === "scheduled" && appointment.scheduledAt >= now,
    ).length ?? 0;
  const todayCount =
    appointments?.filter((appointment) => {
      const date = new Date(appointment.scheduledAt);
      const today = new Date(now);
      return (
        appointment.status === "scheduled" &&
        date.getFullYear() === today.getFullYear() &&
        date.getMonth() === today.getMonth() &&
        date.getDate() === today.getDate()
      );
    }).length ?? 0;
  const completedCount =
    appointments?.filter((appointment) => appointment.status === "completed")
      .length ?? 0;
  const cancelledCount =
    appointments?.filter((appointment) => appointment.status === "cancelled")
      .length ?? 0;
  const normalizedAppointmentSearch = appointmentSearch.trim().toLowerCase();
  const filteredAppointments = appointments?.filter(
    (appointment) =>
      (appointmentFilter === "all" ||
        appointment.status === appointmentFilter) &&
      [
        appointment.patientName,
        appointment.doctorName,
        appointment.reason,
      ].some((value) =>
        value.toLowerCase().includes(normalizedAppointmentSearch),
      ),
  );

  function resetUserForm() {
    setName("");
    setEmail("");
    setRole("patient");
    setIsUserActive(true);
    setEditingUserId(null);
  }

  function resetAppointmentForm() {
    setPatientId("");
    setDoctorId("");
    setScheduledAt("");
    setReason("");
    setAppointmentStatus("scheduled");
    setEditingAppointmentId(null);
  }

  function startEditingUser(user: NonNullable<typeof users>[number]) {
    setName(user.name ?? "");
    setEmail(user.email ?? "");
    setRole(user.role);
    setIsUserActive(user.isActive);
    setEditingUserId(user._id);
    setError("");
    setSuccess("");
  }

  function startEditingAppointment(
    appointment: NonNullable<typeof appointments>[number],
  ) {
    setPatientId(isAdmin ? appointment.patientId : "");
    setDoctorId(appointment.doctorId);
    setScheduledAt(toLocalDateTimeInput(appointment.scheduledAt));
    setReason(appointment.reason);
    setAppointmentStatus(appointment.status);
    setEditingAppointmentId(appointment._id);
    setError("");
    setSuccess("");
  }

  async function handleAppointmentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!doctorId || !scheduledAt || (isAdmin && !patientId)) {
      setError("Choose all required appointment details.");
      return;
    }

    setIsSaving(true);
    setError("");
    setSuccess("");
    try {
      const appointmentDetails = {
        ...(isAdmin && patientId ? { patientId } : {}),
        doctorId,
        scheduledAt: new Date(scheduledAt).getTime(),
        reason: reason.trim(),
      };
      if (editingAppointmentId) {
        await updateAppointment({
          id: editingAppointmentId,
          ...appointmentDetails,
          status: appointmentStatus,
        });
        resetAppointmentForm();
        setSuccess("Appointment updated successfully.");
      } else {
        await createAppointment(appointmentDetails);
        resetAppointmentForm();
        setSuccess("Appointment booked successfully.");
      }
    } catch (saveError) {
      setError(actionErrorMessage(saveError, "Could not save appointment."));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleAppointmentStatusChange(
    appointment: NonNullable<typeof appointments>[number],
    status: AppointmentStatus,
  ) {
    setUpdatingAppointmentId(appointment._id);
    setError("");
    setSuccess("");
    try {
      await updateAppointment({ id: appointment._id, status });
      setSuccess(`Appointment marked ${status}.`);
    } catch (updateError) {
      setError(
        actionErrorMessage(updateError, "Could not update appointment."),
      );
    } finally {
      setUpdatingAppointmentId(null);
    }
  }

  async function handleDeleteAppointment(
    appointment: NonNullable<typeof appointments>[number],
  ) {
    if (
      !window.confirm(
        `Delete the appointment for ${appointment.patientName}? This cannot be undone.`,
      )
    ) {
      return;
    }

    setDeletingAppointmentId(appointment._id);
    setError("");
    setSuccess("");
    try {
      await deleteAppointment({ id: appointment._id });
      if (editingAppointmentId === appointment._id) {
        resetAppointmentForm();
      }
      setSuccess("Appointment deleted successfully.");
    } catch (deleteError) {
      setError(
        actionErrorMessage(deleteError, "Could not delete appointment."),
      );
    } finally {
      setDeletingAppointmentId(null);
    }
  }

  async function handleUpdateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingUserId) {
      return;
    }

    setIsSaving(true);
    setError("");
    setSuccess("");
    try {
      await updateUser({
        id: editingUserId,
        name: name.trim(),
        email: email.trim(),
        role,
        isActive: isUserActive,
      });
      resetUserForm();
      setSuccess("User access updated.");
    } catch (updateError) {
      setError(actionErrorMessage(updateError, "Could not update user."));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleToggleUserActive(
    user: NonNullable<typeof users>[number],
  ) {
    const isActive = !user.isActive;
    if (
      !isActive &&
      !window.confirm(`Suspend access for ${user.name ?? "this account"}?`)
    ) {
      return;
    }

    setUpdatingUserId(user._id);
    setError("");
    setSuccess("");
    try {
      await updateUser({
        id: user._id,
        name: user.name ?? "",
        email: user.email ?? "",
        role: user.role,
        isActive,
      });
      setSuccess(isActive ? "Account access restored." : "Account suspended.");
    } catch (updateError) {
      setError(
        actionErrorMessage(updateError, "Could not update account access."),
      );
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleBootstrapAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    try {
      await bootstrapAdmin({ token: bootstrapToken });
      setBootstrapToken("");
      setSuccess("Administrator access is now enabled for your account.");
    } catch (bootstrapError) {
      setError(
        actionErrorMessage(
          bootstrapError,
          "Could not set up administrator access.",
        ),
      );
    }
  }

  if (currentUser === undefined) {
    return <div className="auth-loading">Loading your account…</div>;
  }
  if (currentUser === null) {
    return (
      <div className="auth-loading">
        Account profile unavailable.{" "}
        <button className="inline-link" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    );
  }
  if (!currentUser.isActive) {
    return (
      <div className="auth-page">
        <section className="auth-panel">
          <p className="eyebrow">ACCOUNT DISABLED</p>
          <h1>Access unavailable</h1>
          <p>
            Contact a workspace administrator if you believe this is a mistake.
          </p>
          <button
            className="secondary-button"
            type="button"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        </section>
      </div>
    );
  }
  if (!currentUser.name || !currentUser.email) {
    return (
      <ProfileSetup
        name={currentUser.name ?? ""}
        email={currentUser.email ?? ""}
      />
    );
  }

  const availableSections = sectionsForRole(currentUser.role);
  // If a role change removes the open section, fall back to appointments.
  const visibleSection = availableSections.includes(activeSection)
    ? activeSection
    : "appointments";

  return (
    <div className="app">
      <IdleSignOut role={currentUser.role} />
      <header className="app-header">
        <div>
          <p className="eyebrow">CAREFLOW · WORKSPACE</p>
          <h1>{sectionCopy[visibleSection].title}</h1>
          <p>
            {visibleSection === "messages" && isAdmin
              ? "Review direct messages between doctors and patients. Each review is audited."
              : sectionCopy[visibleSection].description}
          </p>
        </div>
        <div className="header-actions">
          <div className="account-summary">
            <strong>{currentUser.name}</strong>
            <span>{currentUser.role}</span>
          </div>
          <nav className="main-nav" aria-label="Main navigation">
            {availableSections.map((section) => (
              <button
                key={section}
                type="button"
                className={visibleSection === section ? "active" : ""}
                aria-current={visibleSection === section ? "page" : undefined}
                onClick={() => {
                  setActiveSection(section);
                  setError("");
                  setSuccess("");
                }}
              >
                {sectionCopy[section].label}
                {section === "notifications" && (unreadCount ?? 0) > 0 && (
                  <span
                    className="nav-badge"
                    aria-label={`${unreadCount} unread`}
                  >
                    {(unreadCount ?? 0) >= 100 ? "99+" : unreadCount}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <button
            className="secondary-button sign-out-button"
            type="button"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        </div>
      </header>

      {error && (
        <p className="form-message error-message page-message" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="form-message success-message page-message" role="status">
          {success}
        </p>
      )}

      {bootstrapStatus?.available && (
        <section
          className="bootstrap-panel"
          aria-labelledby="bootstrap-heading"
        >
          <div>
            <h2 id="bootstrap-heading">Set up the first administrator</h2>
            <p>
              {bootstrapStatus.configured
                ? "Use the one-time setup code configured for this Convex deployment."
                : "A workspace owner must configure ADMIN_BOOTSTRAP_TOKEN in Convex first."}
            </p>
          </div>
          {bootstrapStatus.configured && (
            <form className="bootstrap-form" onSubmit={handleBootstrapAdmin}>
              <label className="visually-hidden" htmlFor="bootstrap-token">
                Administrator setup code
              </label>
              <input
                id="bootstrap-token"
                type="password"
                autoComplete="off"
                required
                value={bootstrapToken}
                onChange={(event) => setBootstrapToken(event.target.value)}
                placeholder="One-time setup code"
              />
              <button className="submit-button" type="submit">
                Set up admin
              </button>
            </form>
          )}
        </section>
      )}

      {(visibleSection === "appointments" || visibleSection === "people") &&
        (visibleSection === "appointments" ? (
          <section className="stats-grid" aria-label="Appointment overview">
            <article className="stat-card">
              <span className="stat-label">Appointments</span>
              <strong>{appointments?.length ?? "…"}</strong>
              <span className="stat-detail">Visible to your account</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">Upcoming</span>
              <strong>
                {appointments === undefined ? "…" : upcomingCount}
              </strong>
              <span className="stat-detail">Scheduled from now on</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">Today</span>
              <strong>{appointments === undefined ? "…" : todayCount}</strong>
              <span className="stat-detail">Visits scheduled today</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">Completed</span>
              <strong>
                {appointments === undefined ? "…" : completedCount}
              </strong>
              <span className="stat-detail">{cancelledCount} cancelled</span>
            </article>
          </section>
        ) : (
          <section className="stats-grid" aria-label="Directory overview">
            <article className="stat-card">
              <span className="stat-label">Total users</span>
              <strong>{users?.length ?? "…"}</strong>
              <span className="stat-detail">Registered accounts</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">Patients</span>
              <strong>{users === undefined ? "…" : patientCount}</strong>
              <span className="stat-detail">Patient accounts</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">Doctors</span>
              <strong>{users === undefined ? "…" : doctorCount}</strong>
              <span className="stat-detail">Care professionals</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">Active accounts</span>
              <strong>{users === undefined ? "…" : activeUsers.length}</strong>
              <span className="stat-detail">{adminCount} administrators</span>
            </article>
          </section>
        ))}

      <main>
        {visibleSection === "appointments" ? (
          <div
            className={
              isAdmin || isPatient
                ? "dashboard-grid appointment-dashboard"
                : "appointment-dashboard"
            }
          >
            {(isAdmin || isPatient) && (
              <section
                className="form-panel"
                aria-labelledby="appointment-form-heading"
              >
                <p className="eyebrow">VISIT DETAILS</p>
                <h2 id="appointment-form-heading">
                  {editingAppointmentId ? "Edit appointment" : "Book a visit"}
                </h2>
                {doctors.length === 0 && (
                  <p className="form-hint">
                    No active doctors are available. Contact an administrator.
                  </p>
                )}
                <form className="user-form" onSubmit={handleAppointmentSubmit}>
                  {isAdmin && (
                    <label className="form-field">
                      <span>Patient</span>
                      <select
                        required
                        value={patientId}
                        onChange={(event) =>
                          setPatientId(event.target.value as Id<"users"> | "")
                        }
                      >
                        <option value="">Select a patient</option>
                        {patients.map((patient) => (
                          <option key={patient._id} value={patient._id}>
                            {patient.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="form-field">
                    <span>Doctor</span>
                    <select
                      required
                      value={doctorId}
                      onChange={(event) =>
                        setDoctorId(event.target.value as Id<"users"> | "")
                      }
                    >
                      <option value="">Select a doctor</option>
                      {doctors.map((doctor) => (
                        <option key={doctor._id} value={doctor._id}>
                          {doctor.name}
                          {doctor.specialty ? ` — ${doctor.specialty}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="form-field">
                    <span>Date and time</span>
                    <input
                      type="datetime-local"
                      required
                      min={
                        appointmentStatus === "scheduled" && now > 0
                          ? toLocalDateTimeInput(now + 60_000)
                          : undefined
                      }
                      value={scheduledAt}
                      onChange={(event) => setScheduledAt(event.target.value)}
                    />
                    <span className="field-hint">
                      Visits use 30-minute slots; overlapping bookings are
                      blocked.
                    </span>
                  </label>

                  <label className="form-field">
                    <span>Visit reason</span>
                    <textarea
                      required
                      rows={3}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      placeholder="Brief reason for the visit"
                    />
                  </label>

                  {editingAppointmentId && (
                    <label className="form-field">
                      <span>Status</span>
                      <select
                        value={appointmentStatus}
                        onChange={(event) =>
                          setAppointmentStatus(
                            event.target.value as AppointmentStatus,
                          )
                        }
                      >
                        <option value="scheduled">Scheduled</option>
                        {isAdmin && (
                          <option value="completed">Completed</option>
                        )}
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </label>
                  )}

                  <div className="form-actions">
                    <button
                      className="submit-button"
                      type="submit"
                      disabled={isSaving || doctors.length === 0}
                    >
                      {isSaving
                        ? "Saving…"
                        : editingAppointmentId
                          ? "Save appointment"
                          : "Book appointment"}
                    </button>
                    {editingAppointmentId && (
                      <button
                        className="secondary-button"
                        type="button"
                        onClick={resetAppointmentForm}
                        disabled={isSaving}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </section>
            )}

            <section
              className="appointments-panel"
              aria-labelledby="appointments-heading"
            >
              <div className="directory-heading">
                <div>
                  <p className="eyebrow">SCHEDULE</p>
                  <h2 id="appointments-heading">
                    {isDoctor ? "My appointments" : "Appointments"}
                  </h2>
                </div>
                <span className="user-count">
                  {appointments === undefined
                    ? "…"
                    : `${filteredAppointments?.length} shown`}
                </span>
              </div>
              <label className="search-field">
                <span className="visually-hidden">Search appointments</span>
                <input
                  type="search"
                  value={appointmentSearch}
                  onChange={(event) => setAppointmentSearch(event.target.value)}
                  placeholder="Search patient, doctor, or reason"
                />
              </label>
              <div className="role-filters" aria-label="Filter appointments">
                {(
                  [
                    ["all", "All", appointments?.length ?? 0],
                    [
                      "scheduled",
                      "Scheduled",
                      appointments?.filter(
                        (appointment) => appointment.status === "scheduled",
                      ).length ?? 0,
                    ],
                    ["completed", "Completed", completedCount],
                    ["cancelled", "Cancelled", cancelledCount],
                  ] as const
                ).map(([filter, label, count]) => (
                  <button
                    className={`filter-button${appointmentFilter === filter ? " active" : ""}`}
                    type="button"
                    key={filter}
                    onClick={() => setAppointmentFilter(filter)}
                    aria-pressed={appointmentFilter === filter}
                  >
                    {label}
                    <span>{appointments === undefined ? "…" : count}</span>
                  </button>
                ))}
              </div>

              {appointments === undefined ? (
                <p className="empty-state">Loading appointments...</p>
              ) : appointments.length === 0 ? (
                <p className="empty-state">
                  No appointments yet. Book a visit or wait for a booking.
                </p>
              ) : filteredAppointments?.length === 0 ? (
                <p className="empty-state">
                  No appointments match these filters.
                </p>
              ) : (
                <div className="schedule">
                  {groupAppointments(filteredAppointments ?? [], now).map(
                    (bucket) => (
                      <div className="schedule-bucket" key={bucket.label}>
                        <h3 className="schedule-bucket-title">
                          {bucket.label}
                          <span>{bucket.count}</span>
                        </h3>
                        {bucket.days.map((day) => (
                          <div className="schedule-day" key={day.key}>
                            <p className="schedule-day-label">{day.label}</p>
                            <div className="schedule-table" role="table">
                              <div
                                className={`schedule-row schedule-head${isDoctor ? " no-doctor" : ""}`}
                                role="row"
                              >
                                <span role="columnheader">Time</span>
                                <span role="columnheader">
                                  {isPatient ? "Visit" : "Patient"}
                                </span>
                                {!isDoctor && (
                                  <span role="columnheader">Doctor</span>
                                )}
                                <span role="columnheader">Status</span>
                                <span role="columnheader">
                                  <span className="visually-hidden">
                                    Actions
                                  </span>
                                </span>
                              </div>
                              {day.items.map((appointment) => {
                                const canEdit = isAdmin || isPatient;
                                const canDelete =
                                  isAdmin ||
                                  (isPatient &&
                                    appointment.status === "scheduled");
                                const busy =
                                  isSaving ||
                                  deletingAppointmentId !== null ||
                                  updatingAppointmentId !== null;
                                return (
                                  <div
                                    className={`schedule-row${isDoctor ? " no-doctor" : ""}${appointment.status === "cancelled" ? " is-cancelled" : ""}`}
                                    role="row"
                                    key={appointment._id}
                                  >
                                    <span
                                      className="schedule-time"
                                      role="cell"
                                    >
                                      {formatTime(appointment.scheduledAt)}
                                    </span>
                                    <span
                                      className="schedule-person"
                                      role="cell"
                                    >
                                      {!isPatient && (
                                        <span
                                          className="avatar"
                                          aria-hidden="true"
                                        >
                                          {initials(appointment.patientName)}
                                        </span>
                                      )}
                                      <span className="schedule-person-text">
                                        <strong>
                                          {isPatient
                                            ? appointment.reason
                                            : appointment.patientName}
                                        </strong>
                                        <small>
                                          {isPatient
                                            ? `Dr. ${appointment.doctorName}`
                                            : appointment.reason}
                                        </small>
                                      </span>
                                    </span>
                                    {!isDoctor && (
                                      <span
                                        className="schedule-doctor"
                                        role="cell"
                                      >
                                        Dr. {appointment.doctorName}
                                      </span>
                                    )}
                                    <span role="cell">
                                      <span
                                        className={`status-badge status-${appointment.status}`}
                                      >
                                        {appointment.status}
                                      </span>
                                    </span>
                                    <span
                                      className="schedule-actions"
                                      role="cell"
                                    >
                                      {(isDoctor || isAdmin) &&
                                        appointment.status === "scheduled" &&
                                        appointment.scheduledAt <= now && (
                                          <button
                                            className="text-button"
                                            type="button"
                                            onClick={() =>
                                              handleAppointmentStatusChange(
                                                appointment,
                                                "completed",
                                              )
                                            }
                                            disabled={busy}
                                          >
                                            Complete
                                          </button>
                                        )}
                                      {canEdit && (
                                        <button
                                          className="text-button"
                                          type="button"
                                          onClick={() =>
                                            startEditingAppointment(appointment)
                                          }
                                          disabled={busy}
                                        >
                                          Edit
                                        </button>
                                      )}
                                      {appointment.status === "scheduled" && (
                                        <button
                                          className="text-button delete-button"
                                          type="button"
                                          onClick={() =>
                                            handleAppointmentStatusChange(
                                              appointment,
                                              "cancelled",
                                            )
                                          }
                                          disabled={busy}
                                        >
                                          Cancel
                                        </button>
                                      )}
                                      {canDelete && (
                                        <button
                                          className="text-button delete-button"
                                          type="button"
                                          onClick={() =>
                                            handleDeleteAppointment(appointment)
                                          }
                                          disabled={busy}
                                        >
                                          {deletingAppointmentId ===
                                          appointment._id
                                            ? "Deleting…"
                                            : "Delete"}
                                        </button>
                                      )}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ),
                  )}
                </div>
              )}
            </section>
          </div>
        ) : visibleSection === "people" ? (
          <div className="dashboard-grid">
            <section className="form-panel" aria-labelledby="user-form-heading">
              <p className="eyebrow">ACCOUNT ACCESS</p>
              <h2 id="user-form-heading">
                {editingUserId ? "Edit account" : "Register an account"}
              </h2>
              {editingUserId ? (
                <form className="user-form" onSubmit={handleUpdateUser}>
                  <label className="form-field">
                    <span>Full name</span>
                    <input
                      autoComplete="name"
                      required
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Contact email</span>
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Role</span>
                    <select
                      value={role}
                      onChange={(event) =>
                        setRole(event.target.value as AppRole)
                      }
                    >
                      <option value="patient">Patient</option>
                      <option value="doctor">Doctor</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </label>
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={isUserActive}
                      onChange={(event) =>
                        setIsUserActive(event.target.checked)
                      }
                    />
                    <span>Account active</span>
                  </label>
                  <div className="form-actions">
                    <button
                      className="submit-button"
                      type="submit"
                      disabled={isSaving}
                    >
                      {isSaving ? "Saving…" : "Save access"}
                    </button>
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={resetUserForm}
                      disabled={isSaving}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="form-hint">
                    Register a doctor or patient below, or select an account to
                    change its role, edit its profile, or suspend access.
                  </p>
                  <CreateAccountForm />
                </>
              )}
              {editingUserId &&
                users?.find((user) => user._id === editingUserId)?.role !==
                  "admin" && (
                  <div className="nested-profile">
                    <ProfileEditor userId={editingUserId} />
                  </div>
                )}
              {editingUserId && editingUserId !== currentUser._id && (
                <div className="nested-profile">
                  <UserSessionsAdmin
                    userId={editingUserId}
                    userName={name || "this user"}
                    now={now}
                  />
                </div>
              )}
            </section>

            <section className="users-section" aria-labelledby="users-heading">
              <div className="directory-heading">
                <div>
                  <p className="eyebrow">ADMIN ONLY</p>
                  <h2 id="users-heading">Workspace accounts</h2>
                </div>
                <span className="user-count">
                  {users === undefined ? "…" : `${filteredUsers?.length} shown`}
                </span>
              </div>
              <label className="search-field">
                <span className="visually-hidden">Search accounts</span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search name, email, or role"
                />
              </label>
              <div className="role-filters" aria-label="Filter accounts">
                {(
                  [
                    ["all", "Everyone", users?.length ?? 0],
                    ["patient", "Patients", patientCount],
                    ["doctor", "Doctors", doctorCount],
                    ["admin", "Admins", adminCount],
                  ] as const
                ).map(([filter, label, count]) => (
                  <button
                    className={`filter-button${roleFilter === filter ? " active" : ""}`}
                    type="button"
                    key={filter}
                    onClick={() => setRoleFilter(filter)}
                    aria-pressed={roleFilter === filter}
                  >
                    {label}
                    <span>{users === undefined ? "…" : count}</span>
                  </button>
                ))}
              </div>
              {users === undefined ? (
                <p className="empty-state">Loading accounts...</p>
              ) : filteredUsers?.length === 0 ? (
                <p className="empty-state">No accounts match these filters.</p>
              ) : (
                <div className="user-list">
                  {filteredUsers?.map((user) => (
                    <article className="user-card" key={user._id}>
                      <div>
                        <h3>{user.name ?? "Profile not completed"}</h3>
                        <p>{user.email ?? "Contact email not set"}</p>
                        {!user.isActive && (
                          <p className="inactive-label">Access suspended</p>
                        )}
                      </div>
                      <div className="user-card-actions">
                        <span className="role-badge">{user.role}</span>
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => startEditingUser(user)}
                          disabled={
                            isSaving ||
                            updatingUserId !== null ||
                            updatingAppointmentId !== null
                          }
                        >
                          Edit
                        </button>
                        <button
                          className="text-button delete-button"
                          type="button"
                          onClick={() => handleToggleUserActive(user)}
                          disabled={
                            updatingUserId !== null ||
                            isSaving ||
                            user._id === currentUser._id
                          }
                        >
                          {updatingUserId === user._id
                            ? "Updating…"
                            : user.isActive
                              ? "Suspend"
                              : "Reactivate"}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : visibleSection === "records" ? (
          <RecordsPanel
            currentUser={currentUser}
            selectedPatientId={chartPatientId}
            onSelectPatient={setChartPatientId}
          />
        ) : visibleSection === "prescriptions" ? (
          <PrescriptionsPanel
            currentUser={currentUser}
            selectedPatientId={chartPatientId}
            onSelectPatient={setChartPatientId}
          />
        ) : visibleSection === "notifications" ? (
          <NotificationsPanel now={now} />
        ) : visibleSection === "profile" ? (
          <div className="dashboard-grid">
            <section className="form-panel" aria-labelledby="profile-heading">
              <p className="eyebrow">ACCOUNT</p>
              <h2 id="profile-heading">{currentUser.name}</h2>
              <p className="form-hint">
                {currentUser.email} · {currentUser.role}
              </p>
              {isPatient && (
                <div className="nested-profile">
                  <MyDoctorsList />
                </div>
              )}
              <div className="nested-profile">
                <ChangePasswordForm />
              </div>
              <div className="nested-profile">
                <MySessions now={now} />
              </div>
            </section>
            <section className="users-section">
              <ProfileEditor userId={currentUser._id} />
            </section>
          </div>
        ) : visibleSection === "audit" ? (
          <AuditLogPanel />
        ) : visibleSection === "assignments" ? (
          <AssignmentsPanel />
        ) : visibleSection === "patients" ? (
          <MyPatientsPanel
            now={now}
            onOpen={(section, patientId) => {
              setChartPatientId(patientId);
              setActiveSection(section);
              setError("");
              setSuccess("");
            }}
          />
        ) : (
          <MessagingPanel
            currentUserId={currentUser._id}
            isAdmin={isAdmin}
            contacts={messageContacts ?? []}
            messages={messages}
          />
        )}
      </main>
    </div>
  );
}

function MessagingPanel({
  currentUserId,
  isAdmin,
  contacts,
  messages,
}: {
  currentUserId: Id<"users">;
  isAdmin: boolean;
  contacts: MessageContact[];
  messages: MessageRecord[] | undefined;
}) {
  const sendMessage = useMutation(api.messages.sendMessage);
  const [selectedConversationId, setSelectedConversationId] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const conversations = new Map<
    string,
    { id: string; recipientId: Id<"users">; label: string }
  >();

  for (const contact of contacts) {
    const id = conversationId(currentUserId, contact._id);
    conversations.set(id, {
      id,
      recipientId: contact._id,
      label: `${contact.name} (${contact.role})`,
    });
  }

  for (const message of messages ?? []) {
    const id = conversationId(message.senderId, message.recipientId);
    if (conversations.has(id)) {
      continue;
    }

    if (isAdmin) {
      conversations.set(id, {
        id,
        recipientId: message.recipientId,
        label: `${message.senderName} (${message.senderRole}) ↔ ${message.recipientName} (${message.recipientRole})`,
      });
    } else {
      const isSender = message.senderId === currentUserId;
      const contactId = isSender ? message.recipientId : message.senderId;
      const contactName = isSender ? message.recipientName : message.senderName;
      const contactRole = isSender ? message.recipientRole : message.senderRole;
      if (contactRole !== "admin") {
        conversations.set(id, {
          id,
          recipientId: contactId,
          label: `${contactName} (${contactRole})`,
        });
      }
    }
  }

  const conversationList = [...conversations.values()].sort((a, b) =>
    a.label.localeCompare(b.label),
  );
  const selectedId = conversationList.some(
    (conversation) => conversation.id === selectedConversationId,
  )
    ? selectedConversationId
    : (conversationList[0]?.id ?? "");
  const selectedConversation = conversationList.find(
    (conversation) => conversation.id === selectedId,
  );
  const conversationMessages = (messages ?? [])
    .filter(
      (message) =>
        conversationId(message.senderId, message.recipientId) === selectedId,
    )
    .sort((a, b) => a.createdAt - b.createdAt);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedConversation || !draft.trim()) {
      return;
    }

    setSending(true);
    setError("");
    try {
      await sendMessage({
        recipientId: selectedConversation.recipientId,
        body: draft,
      });
      setDraft("");
    } catch (sendError) {
      setError(actionErrorMessage(sendError, "Could not send message."));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="messaging-panel" aria-labelledby="messages-heading">
      <div className="directory-heading">
        <div>
          <p className="eyebrow">{isAdmin ? "ADMIN VIEW" : "DIRECT CHAT"}</p>
          <h2 id="messages-heading">
            {isAdmin ? "Doctor and patient conversations" : "Your messages"}
          </h2>
        </div>
      </div>
      <label className="form-field conversation-picker">
        <span>{isAdmin ? "Conversation" : "Chat with"}</span>
        <select
          value={selectedId}
          onChange={(event) => setSelectedConversationId(event.target.value)}
          disabled={conversationList.length === 0}
        >
          {conversationList.length === 0 ? (
            <option value="">
              {isAdmin ? "No conversations yet" : "No available contacts"}
            </option>
          ) : (
            conversationList.map((conversation) => (
              <option key={conversation.id} value={conversation.id}>
                {conversation.label}
              </option>
            ))
          )}
        </select>
      </label>

      {messages === undefined ? (
        <p className="empty-state">Loading messages...</p>
      ) : conversationList.length === 0 ? (
        <p className="empty-state">
          {isAdmin
            ? "No doctor-patient messages to review yet."
            : "No active contacts are available for messaging."}
        </p>
      ) : (
        <>
          <div className="message-list" aria-live="polite">
            {conversationMessages.length === 0 ? (
              <p className="empty-state">
                Start the conversation with a message.
              </p>
            ) : (
              conversationMessages.map((message) => (
                <article
                  className={`message-card${message.senderId === currentUserId ? " own-message" : ""}`}
                  key={message._id}
                >
                  <div className="message-meta">
                    <strong>{message.senderName}</strong>
                    <time dateTime={new Date(message.createdAt).toISOString()}>
                      {formatMessageDate(message.createdAt)}
                    </time>
                  </div>
                  <p>{message.body}</p>
                </article>
              ))
            )}
          </div>
          {isAdmin ? (
            <p className="form-hint">
              Admins can review conversations but cannot send messages.
            </p>
          ) : (
            <form className="message-compose" onSubmit={handleSubmit}>
              <label className="form-field">
                <span>Message</span>
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={2000}
                  rows={3}
                  required
                  placeholder="Write a message..."
                  disabled={sending}
                />
              </label>
              {error && (
                <p className="form-message error-message" role="alert">
                  {error}
                </p>
              )}
              <button
                className="submit-button"
                type="submit"
                disabled={sending || !draft.trim()}
              >
                {sending ? "Sending…" : "Send message"}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}

export default App;
