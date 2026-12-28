import { pgTable, pgEnum, uuid, text, boolean, timestamp, jsonb, index, integer, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const role = pgEnum("role", ["PATIENT", "RECEPTIONIST", "DOCTOR", "LAB_TECH", "REVIEWER", "ADMIN"]);
const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const branches = pgTable("branches", { id: id(), name: text().notNull().unique(), address: text().notNull(), createdAt: createdAt() });

// one account across every branch, so a patient never registers twice
export const users = pgTable("users", {
  id: id(), name: text().notNull(), email: text().notNull().unique(), phone: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(), role: role().notNull().default("PATIENT"),
  branchId: uuid("branch_id").references(() => branches.id), active: boolean().notNull().default(true), createdAt: createdAt(),
});

export const auditLogs = pgTable("audit_logs", {
  id: id(), actorId: uuid("actor_id").references(() => users.id), action: text().notNull(),
  entity: text().notNull(), entityId: uuid("entity_id").notNull(), details: jsonb(), createdAt: createdAt(),
}, (t) => [index("audit_created_idx").on(t.createdAt)]);

export const appointmentStatus = pgEnum("appointment_status", ["BOOKED", "CHECKED_IN", "IN_CONSULTATION", "DONE", "CANCELLED", "NO_SHOW"]);
export const doctors = pgTable("doctors", { userId: uuid("user_id").primaryKey().references(() => users.id), specialty: text().notNull(), fee: integer().notNull() });
export const schedules = pgTable("schedules", {
  id: id(), doctorId: uuid("doctor_id").notNull().references(() => doctors.userId), branchId: uuid("branch_id").notNull().references(() => branches.id),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(), slotMinutes: integer("slot_minutes").notNull(), capacity: integer().notNull(),
  cancelReason: text("cancel_reason"), createdAt: createdAt(),
}, (t) => [uniqueIndex("schedule_doctor_start").on(t.doctorId, t.startsAt)]);
export const appointments = pgTable("appointments", {
  id: id(), scheduleId: uuid("schedule_id").notNull().references(() => schedules.id), patientId: uuid("patient_id").notNull().references(() => users.id),
  serial: integer().notNull(), status: appointmentStatus().notNull().default("BOOKED"), createdAt: createdAt(),
}, (t) => [
  // the database itself prevents double booking, however many requests arrive at once
  uniqueIndex("one_patient_per_serial").on(t.scheduleId, t.serial).where(sql`status <> 'CANCELLED'`),
  uniqueIndex("one_serial_per_patient").on(t.scheduleId, t.patientId).where(sql`status <> 'CANCELLED'`),
]);
export const notifications = pgTable("notifications", { id: id(), userId: uuid("user_id").notNull().references(() => users.id), message: text().notNull(), createdAt: createdAt() });
