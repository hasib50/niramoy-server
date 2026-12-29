import { beforeAll, afterAll, expect, test } from "vitest";
import request from "supertest";
import { sql } from "drizzle-orm";
import "../src/env.js";

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || testUrl === process.env.DATABASE_URL) throw new Error("Set TEST_DATABASE_URL to a separate database");
process.env.DATABASE_URL = testUrl;
process.env.JWT_SECRET ||= "test-secret-at-least-32-characters-long";
process.env.CLIENT_URL ||= "http://localhost:3000";

const { app } = await import("../src/app.js");
const { db, pool } = await import("../src/db/client.js");
const { migrate } = await import("drizzle-orm/node-postgres/migrator");

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.execute(sql`truncate audit_logs, notifications, appointments, schedules, doctors, users, branches cascade`);
});
afterAll(() => pool.end());

const { users, doctors, branches, schedules } = await import("../src/db/schema.js");

async function patient(n: number) {
  const res = await request(app).post("/api/auth/register").send({ name: `Patient ${n}`, email: `q${n}@example.com`, phone: `0150000000${n}`, password: "secret-pass-1" });
  return `Bearer ${res.body.token}`;
}

test("a double click on Next does not skip a patient", async () => {
  const [branch] = await db.insert(branches).values({ name: "Queue", address: "Dhaka" }).returning();
  const staff = async (role: "DOCTOR" | "RECEPTIONIST", n: number) => (await db.insert(users).values({ name: role, email: `${role}@example.com`, phone: `0160000000${n}`, passwordHash: "x", role }).returning())[0];
  const doctor = await staff("DOCTOR", 1), desk = await staff("RECEPTIONIST", 2);
  await db.insert(doctors).values({ userId: doctor.id, specialty: "Medicine", fee: 500 });
  const [s] = await db.insert(schedules).values({ doctorId: doctor.id, branchId: branch.id, startsAt: new Date(Date.now() + 60_000), slotMinutes: 5, capacity: 3 }).returning();
  const { default: jwt } = await import("jsonwebtoken");
  const auth = `Bearer ${jwt.sign({ sub: desk.id }, process.env.JWT_SECRET!)}`;
  for (const n of [1, 2]) {
    const booked = await request(app).post("/api/appointments").set("Authorization", await patient(n)).send({ scheduleId: s.id, serial: n });
    expect((await request(app).post(`/api/appointments/${booked.body.id}/check-in`).set("Authorization", auth)).status).toBe(200);
  }
  const next = () => request(app).post(`/api/queue/${s.id}/next`).set("Authorization", auth).send({ current: null });
  const clicks = await Promise.all([next(), next()]);
  expect(clicks.map((r) => r.status).sort()).toEqual([200, 409]);
  const state = (await request(app).get(`/api/queue/${s.id}`)).body;
  expect(state.current).toBe(1);
  expect(state.waiting).toEqual([2]);
});
