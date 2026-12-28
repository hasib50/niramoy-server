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

const person = { name: "Rahim Uddin", email: "rahim@example.com", phone: "01711111111", password: "secret-pass-1" };
const register = (body: object) => request(app).post("/api/auth/register").send(body);

test("nobody can register themselves as admin", async () => {
  const res = await register({ ...person, role: "ADMIN" });
  expect(res.status).toBe(201);
  expect(res.body.user.role).toBe("PATIENT");
  expect(res.body.user.passwordHash).toBeUndefined();
  const admin = await request(app).get("/api/admin/audit-logs").set("Authorization", `Bearer ${res.body.token}`);
  expect(admin.status).toBe(403);
});

test("two simultaneous registrations create only one account", async () => {
  const twin = { ...person, email: "twin@example.com", phone: "01722222222" };
  const results = await Promise.all([register(twin), register(twin)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
});

test("wrong password and missing token are rejected", async () => {
  expect((await request(app).post("/api/auth/login").send({ email: person.email, password: "wrong-pass" })).status).toBe(401);
  expect((await request(app).get("/api/auth/me")).status).toBe(401);
});
