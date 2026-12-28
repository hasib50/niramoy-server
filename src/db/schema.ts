import { pgTable, pgEnum, uuid, text, boolean, timestamp, jsonb, index } from "drizzle-orm/pg-core";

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
