import { Router } from "express";
import { z } from "zod";
import { and, asc, eq, gte, lt, isNull } from "drizzle-orm";
import { db } from "../db/client.js";
import { users, schedules, appointments, auditLogs } from "../db/schema.js";
import { allow, HttpError } from "../http.js";
import { publish } from "../realtime.js";

export const router = Router();
const uuid = z.uuid();
const dhakaDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function snapshot(scheduleId: string) {
  const [schedule] = await db.select().from(schedules).where(eq(schedules.id, scheduleId));
  if (!schedule) throw new HttpError(404, "Schedule not found");
  const rows = await db.select().from(appointments).where(eq(appointments.scheduleId, scheduleId)).orderBy(asc(appointments.serial));
  return {
    scheduleId, slotMinutes: schedule.slotMinutes, cancelReason: schedule.cancelReason,
    current: rows.find((r) => r.status === "IN_CONSULTATION")?.serial ?? null,
    waiting: rows.filter((r) => r.status === "CHECKED_IN").map((r) => r.serial),
    done: rows.filter((r) => r.status === "DONE").length,
  };
}
const broadcast = async (scheduleId: string) => publish(scheduleId, await snapshot(scheduleId));

// one queue change at a time per schedule; a doctor can only touch their own
async function lockSchedule(tx: Tx, scheduleId: string, me: { id: string; role: string }) {
  const [s] = await tx.select().from(schedules).where(eq(schedules.id, scheduleId)).for("update");
  if (!s || s.cancelReason) throw new HttpError(409, "This schedule is not available");
  if (me.role === "DOCTOR" && s.doctorId !== me.id) throw new HttpError(403, "This is not your schedule");
  if (dhakaDay(s.startsAt) !== dhakaDay(new Date())) throw new HttpError(409, "The queue opens on the day of the schedule");
  return s;
}

router.get("/queue/today", allow("RECEPTIONIST", "DOCTOR", "ADMIN"), async (req, res) => {
  const start = new Date(`${dhakaDay(new Date())}T00:00:00+06:00`);
  const me = res.locals.user;
  res.json(await db.select({ id: schedules.id, startsAt: schedules.startsAt, doctor: users.name }).from(schedules)
    .innerJoin(users, eq(users.id, schedules.doctorId))
    .where(and(gte(schedules.startsAt, start), lt(schedules.startsAt, new Date(start.getTime() + 86_400_000)), isNull(schedules.cancelReason),
      me.role === "DOCTOR" ? eq(schedules.doctorId, me.id) : undefined)).orderBy(asc(schedules.startsAt)));
});

router.get("/queue/:scheduleId", async (req, res) => { res.json(await snapshot(uuid.parse(req.params.scheduleId))); });

router.get("/queue/:scheduleId/board", allow("RECEPTIONIST", "DOCTOR", "ADMIN"), async (req, res) => {
  const id = uuid.parse(req.params.scheduleId);
  const me = res.locals.user;
  const [s] = await db.select().from(schedules).where(eq(schedules.id, id));
  if (!s || (me.role === "DOCTOR" && s.doctorId !== me.id)) throw new HttpError(403, "This is not your schedule");
  res.json(await db.select({ id: appointments.id, serial: appointments.serial, status: appointments.status, patient: users.name }).from(appointments)
    .innerJoin(users, eq(users.id, appointments.patientId)).where(eq(appointments.scheduleId, id)).orderBy(asc(appointments.serial)));
});

router.post("/appointments/:id/:action", allow("RECEPTIONIST"), async (req, res, next) => {
  const action = req.params.action;
  if (action !== "check-in" && action !== "no-show") return next();
  const id = uuid.parse(req.params.id);
  const scheduleId = await db.transaction(async (tx) => {
    const [found] = await tx.select().from(appointments).where(eq(appointments.id, id));
    if (!found) throw new HttpError(404, "Appointment not found");
    await lockSchedule(tx, found.scheduleId, res.locals.user);
    const [row] = await tx.update(appointments).set({ status: action === "check-in" ? "CHECKED_IN" : "NO_SHOW" })
      .where(and(eq(appointments.id, id), eq(appointments.status, "BOOKED"))).returning();
    if (!row) throw new HttpError(409, "This appointment was already updated");
    await tx.insert(auditLogs).values({ actorId: res.locals.user.id, action: action === "check-in" ? "CHECKED_IN" : "NO_SHOW", entity: "appointment", entityId: id });
    return row.scheduleId;
  });
  await broadcast(scheduleId);
  res.json({ ok: true });
});

router.post("/queue/:scheduleId/next", allow("RECEPTIONIST", "DOCTOR"), async (req, res) => {
  // the client says which serial it sees, so a double click cannot skip a patient
  const { current } = z.object({ current: z.number().int().nullable() }).parse(req.body);
  const scheduleId = uuid.parse(req.params.scheduleId);
  await db.transaction(async (tx) => {
    await lockSchedule(tx, scheduleId, res.locals.user);
    const rows = await tx.select().from(appointments).where(eq(appointments.scheduleId, scheduleId)).orderBy(asc(appointments.serial));
    const active = rows.find((r) => r.status === "IN_CONSULTATION");
    if ((active?.serial ?? null) !== current) throw new HttpError(409, "The queue already moved, check the new serial");
    const nextUp = rows.find((r) => r.status === "CHECKED_IN");
    if (!active && !nextUp) throw new HttpError(409, "Nobody is waiting");
    if (active) await tx.update(appointments).set({ status: "DONE" }).where(eq(appointments.id, active.id));
    if (nextUp) await tx.update(appointments).set({ status: "IN_CONSULTATION" }).where(eq(appointments.id, nextUp.id));
    await tx.insert(auditLogs).values({ actorId: res.locals.user.id, action: "QUEUE_ADVANCED", entity: "schedule", entityId: scheduleId, details: { from: current, to: nextUp?.serial ?? null } });
  });
  await broadcast(scheduleId);
  res.json(await snapshot(scheduleId));
});
