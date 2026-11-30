/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as appointments from "../appointments.js";
import type * as assignments from "../assignments.js";
import type * as auditLogs from "../auditLogs.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_careTeam from "../lib/careTeam.js";
import type * as lib_notify from "../lib/notify.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_profiles from "../lib/profiles.js";
import type * as lib_sessionConfig from "../lib/sessionConfig.js";
import type * as lib_sessions from "../lib/sessions.js";
import type * as medicalRecords from "../medicalRecords.js";
import type * as messages from "../messages.js";
import type * as notifications from "../notifications.js";
import type * as prescriptions from "../prescriptions.js";
import type * as profiles from "../profiles.js";
import type * as seed from "../seed.js";
import type * as sessions from "../sessions.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  appointments: typeof appointments;
  assignments: typeof assignments;
  auditLogs: typeof auditLogs;
  auth: typeof auth;
  crons: typeof crons;
  "lib/audit": typeof lib_audit;
  "lib/careTeam": typeof lib_careTeam;
  "lib/notify": typeof lib_notify;
  "lib/permissions": typeof lib_permissions;
  "lib/profiles": typeof lib_profiles;
  "lib/sessionConfig": typeof lib_sessionConfig;
  "lib/sessions": typeof lib_sessions;
  medicalRecords: typeof medicalRecords;
  messages: typeof messages;
  notifications: typeof notifications;
  prescriptions: typeof prescriptions;
  profiles: typeof profiles;
  seed: typeof seed;
  sessions: typeof sessions;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
