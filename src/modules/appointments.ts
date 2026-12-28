import { Router } from "express";
import { z } from "zod";
import { and, asc, desc, eq, gt, isNull, ne } from "drizzle-orm";
import { db } from "../db/client.js";
import { users, doctors, schedules, appointments, notifications, auditLogs, branches } from "../db/schema.js";
import { allow, HttpError } from "../http.js";

export const router = Router();
const uuid = z.uuid();
const slotTime = (s: { startsAt: Date; slotMinutes: number }, serial: number) => new Date(s.startsAt.getTime() + (serial - 1) * s.slotMinutes * 60_000);

router.get("/doctors", async (req, res) => {
  res.json(await db.select({ id: doctors.userId, name: users.name, specialty: doctors.specialty, fee: doctors.fee })
    .from(doctors).innerJoin(users, eq(users.id, doctors.userId)).where(eq(users.active, true)));
});

router.get("/schedules", async (req, res) => {
  const doctorId = uuid.parse(req.query.doctorId);
  const rows = await db.select({ schedule: schedules, branch: branches.name }).from(schedules)
    .innerJoin(branches, eq(branches.id, schedules.branchId))
    .where(and(eq(schedules.doctorId, doctorId), gt(schedules.startsAt, new Date()), isNull(schedules.cancelReason)))
    .orderBy(asc(schedules.startsAt)).limit(14);
  res.json(await Promise.all(rows.map(async ({ schedule, branch }) => {
    const taken = await db.select({ serial: appointments.serial }).from(appointments)
      .where(and(eq(appointments.scheduleId, schedule.id), ne(appointments.status, "CANCELLED")));
    const used = new Set(taken.map((t) => t.serial));
    const free = Array.from({ length: schedule.capacity }, (_, i) => i + 1).filter((n) => !used.has(n));
    return { ...schedule, branch, free: free.map((serial) => ({ serial, time: slotTime(schedule, serial) })) };
  })));
});

router.post("/schedules", allow("ADMIN", "RECEPTIONIST"), async (req, res) => {
  const data = z.object({ doctorId: uuid, branchId: uuid, startsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
    slotMinutes: z.number().int().min(5).max(60), capacity: z.number().int().min(1).max(100) }).parse(req.body);
  if (data.startsAt <= new Date()) throw new HttpError(400, "Schedule must be in the future");
  const created = await db.transaction(async (tx) => {
    // lock the doctor so two overlapping schedules cannot be created together
    const [doctor] = await tx.select().from(doctors).where(eq(doctors.userId, data.doctorId)).for("update");
    if (!doctor) throw new HttpError(404, "Doctor not found");
    const end = (s: typeof data) => s.startsAt.getTime() + s.capacity * s.slotMinutes * 60_000;
    const others = await tx.select().from(schedules).where(and(eq(schedules.doctorId, data.doctorId), isNull(schedules.cancelReason)));
    if (others.some((o) => data.startsAt.getTime() < end(o) && o.startsAt.getTime() < end(data))) throw new HttpError(409, "Doctor already has a schedule at this time");
    const [row] = await tx.insert(schedules).values(data).returning();
    await tx.insert(auditLogs).values({ actorId: res.locals.user.id, action: "SCHEDULE_CREATED", entity: "schedule", entityId: row.id });
    return row;
  });
  res.status(201).json(created);
});

router.post("/appointments", allow("PATIENT", "RECEPTIONIST"), async (req, res) => {
  const body = z.object({ scheduleId: uuid, serial: z.number().int().min(1), patientId: uuid.optional() }).parse(req.body);
  const me = res.locals.user;
  const patientId = me.role === "PATIENT" ? me.id : body.patientId; // a patient can only book for themselves
  if (!patientId) throw new HttpError(400, "Choose a patient");
  const booked = await db.transaction(async (tx) => {
    // shared lock: bookings run together, but not while the schedule is being cancelled
    const [schedule] = await tx.select().from(schedules).where(eq(schedules.id, body.scheduleId)).for("share");
    if (!schedule || schedule.cancelReason) throw new HttpError(409, "This schedule is not available");
    if (body.serial > schedule.capacity) throw new HttpError(400, "No such serial");
    if (slotTime(schedule, body.serial) <= new Date()) throw new HttpError(409, "This time has passed");
    const [patient] = await tx.select().from(users).where(and(eq(users.id, patientId), eq(users.role, "PATIENT")));
    if (!patient) throw new HttpError(404, "Patient not found");
    const [row] = await tx.insert(appointments).values({ scheduleId: schedule.id, serial: body.serial, patientId }).returning();
    await tx.insert(auditLogs).values({ actorId: me.id, action: "APPOINTMENT_BOOKED", entity: "appointment", entityId: row.id });
    return { ...row, time: slotTime(schedule, row.serial) };
  });
  res.status(201).json(booked);
});

router.get("/appointments/mine", allow("PATIENT"), async (req, res) => {
  const rows = await db.select({ a: appointments, s: schedules, doctor: users.name }).from(appointments)
    .innerJoin(schedules, eq(schedules.id, appointments.scheduleId)).innerJoin(users, eq(users.id, schedules.doctorId))
    .where(eq(appointments.patientId, res.locals.user.id)).orderBy(desc(schedules.startsAt));
  res.json(rows.map(({ a, s, doctor }) => ({ ...a, doctor, time: slotTime(s, a.serial) })));
});

router.post("/appointments/:id/cancel", allow("PATIENT", "RECEPTIONIST", "ADMIN"), async (req, res) => {
  const me = res.locals.user;
  await db.transaction(async (tx) => {
    const [row] = await tx.update(appointments).set({ status: "CANCELLED" }).where(and(
      eq(appointments.id, uuid.parse(req.params.id)), eq(appointments.status, "BOOKED"),
      me.role === "PATIENT" ? eq(appointments.patientId, me.id) : undefined)).returning();
    if (!row) throw new HttpError(409, "This appointment cannot be cancelled");
    await tx.insert(auditLogs).values({ actorId: me.id, action: "APPOINTMENT_CANCELLED", entity: "appointment", entityId: row.id });
  });
  res.json({ ok: true });
});

// doctor unavailable: close the schedule, cancel bookings and tell every patient, all or nothing
router.post("/schedules/:id/cancel", allow("ADMIN", "RECEPTIONIST", "DOCTOR"), async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3).max(200) }).parse(req.body);
  const me = res.locals.user;
  const affected = await db.transaction(async (tx) => {
    const [schedule] = await tx.select().from(schedules).where(eq(schedules.id, uuid.parse(req.params.id))).for("update");
    if (!schedule || schedule.cancelReason) throw new HttpError(409, "Schedule not found or already cancelled");
    if (me.role === "DOCTOR" && schedule.doctorId !== me.id) throw new HttpError(403, "This is not your schedule");
    await tx.update(schedules).set({ cancelReason: reason }).where(eq(schedules.id, schedule.id));
    const rows = await tx.update(appointments).set({ status: "CANCELLED" })
      .where(and(eq(appointments.scheduleId, schedule.id), eq(appointments.status, "BOOKED"))).returning();
    const when = schedule.startsAt.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" });
    if (rows.length) await tx.insert(notifications).values(rows.map((r) => ({ userId: r.patientId, message: `Your appointment on ${when} was cancelled: ${reason}. Please book another time.` })));
    await tx.insert(auditLogs).values({ actorId: me.id, action: "SCHEDULE_CANCELLED", entity: "schedule", entityId: schedule.id, details: { reason } });
    return rows.length;
  });
  res.json({ affected });
});

router.get("/notifications", allow(), async (req, res) => {
  res.json(await db.select().from(notifications).where(eq(notifications.userId, res.locals.user.id)).orderBy(desc(notifications.createdAt)).limit(50));
});
