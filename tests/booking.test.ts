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
  const res = await request(app).post("/api/auth/register").send({ name: `Patient ${n}`, email: `p${n}@example.com`, phone: `0180000000${n}`, password: "secret-pass-1" });
  return `Bearer ${res.body.token}`;
}

test("only one patient gets a serial, and cancelling the schedule notifies them", async () => {
  const [branch] = await db.insert(branches).values({ name: "Test", address: "Dhaka" }).returning();
  const [doctor] = await db.insert(users).values({ name: "Dr Test", email: "dr@example.com", phone: "01900000000", passwordHash: "x", role: "DOCTOR" }).returning();
  await db.insert(doctors).values({ userId: doctor.id, specialty: "Medicine", fee: 500 });
  const [schedule] = await db.insert(schedules).values({ doctorId: doctor.id, branchId: branch.id, startsAt: new Date(Date.now() + 86_400_000), slotMinutes: 10, capacity: 5 }).returning();
  const tokens = await Promise.all([1, 2, 3, 4, 5].map(patient));
  const book = (token: string, serial: number) => request(app).post("/api/appointments").set("Authorization", token).send({ scheduleId: schedule.id, serial });

  const race = await Promise.all(tokens.map((t) => book(t, 1)));
  expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  const winner = tokens[race.findIndex((r) => r.status === 201)];
  expect((await book(winner, 2)).status).toBe(409); // one serial per patient

  const id = race.find((r) => r.status === 201)!.body.id;
  const other = tokens.find((t) => t !== winner)!;
  expect((await request(app).post(`/api/appointments/${id}/cancel`).set("Authorization", other)).status).toBe(409); // not theirs
  expect((await request(app).post(`/api/appointments/${id}/cancel`).set("Authorization", winner)).status).toBe(200);
  expect((await book(other, 1)).status).toBe(201); // freed serial can be booked again

  const admin = await db.insert(users).values({ name: "Admin", email: "a@example.com", phone: "01900000001", passwordHash: "x", role: "ADMIN" }).returning();
  const { default: jwt } = await import("jsonwebtoken");
  const token = `Bearer ${jwt.sign({ sub: admin[0].id }, process.env.JWT_SECRET!)}`;
  const cancel = await request(app).post(`/api/schedules/${schedule.id}/cancel`).set("Authorization", token).send({ reason: "Doctor emergency" });
  expect(cancel.body.affected).toBe(1);
  expect((await request(app).get("/api/notifications").set("Authorization", other)).body).toHaveLength(1);
});
