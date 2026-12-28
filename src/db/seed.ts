import bcrypt from "bcryptjs";
import { db, pool } from "./client.js";
import { branches, users, role } from "./schema.js";
import { need } from "../env.js";

const passwordHash = await bcrypt.hash(need("SEED_PASSWORD"), 12);
await db.insert(branches).values([{ name: "Dhanmondi", address: "Dhanmondi, Dhaka" }, { name: "Savar", address: "Savar, Dhaka" }]).onConflictDoNothing();
const [branch] = await db.select().from(branches).limit(1);
for (const [i, r] of role.enumValues.entries()) {
  const slug = r.toLowerCase().replace("_", "");
  await db.insert(users).values({ name: `Demo ${slug}`, email: `${slug}@niramoy.test`, phone: `0170000000${i}`, passwordHash, role: r, branchId: r === "PATIENT" ? null : branch.id }).onConflictDoNothing();
}
console.log("Seeded demo branches and one user per role");
await pool.end();
