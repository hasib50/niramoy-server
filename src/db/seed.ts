import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db, pool } from "./client.js";
import { branches, users, role, doctors, schedules } from "./schema.js";
import { need } from "../env.js";

const passwordHash = await bcrypt.hash(need("SEED_PASSWORD"), 12);
await db.insert(branches).values([{ name: "Dhanmondi", address: "Dhanmondi, Dhaka" }, { name: "Savar", address: "Savar, Dhaka" }]).onConflictDoNothing();
const [branch] = await db.select().from(branches).limit(1);
for (const [i, r] of role.enumValues.entries()) {
  const slug = r.toLowerCase().replace("_", "");
  await db.insert(users).values({ name: `Demo ${slug}`, email: `${slug}@niramoy.test`, phone: `0170000000${i}`, passwordHash, role: r, branchId: r === "PATIENT" ? null : branch.id }).onConflictDoNothing();
}
const [doctor] = await db.select().from(users).where(eq(users.email, "doctor@niramoy.test"));
await db.insert(doctors).values({ userId: doctor.id, specialty: "Medicine", fee: 800 }).onConflictDoNothing();
for (let day = 0; day <= 7; day++) {
  const date = new Date(Date.now() + day * 86_400_000).toISOString().slice(0, 10);
  await db.insert(schedules).values({ doctorId: doctor.id, branchId: branch.id, startsAt: new Date(`${date}T${day ? "17" : "23"}:00:00+06:00`), slotMinutes: 10, capacity: 20 }).onConflictDoNothing();
}
console.log("Seeded branches, one user per role and a week of schedules");
await pool.end();
