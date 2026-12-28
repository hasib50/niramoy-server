import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { need } from "../env.js";
import * as schema from "./schema.js";

export const pool = new pg.Pool({ connectionString: need("DATABASE_URL"), max: 10 });
export const db = drizzle(pool, { schema });
