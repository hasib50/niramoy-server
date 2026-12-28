import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./client.js";

await migrate(db, { migrationsFolder: "drizzle" });
console.log("Database is up to date");
await pool.end();
