import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { desc, eq, getTableColumns } from "drizzle-orm";
import { rateLimit } from "express-rate-limit";
import { db } from "../db/client.js";
import { users, auditLogs, role } from "../db/schema.js";
import { allow, HttpError } from "../http.js";
import { need } from "../env.js";

const account = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().regex(/^01\d{9}$/, "Phone must be 11 digits starting with 01"),
  password: z.string().min(8).max(72),
});
const staff = account.extend({ role: z.enum(role.enumValues), branchId: z.uuid().optional() });
const { passwordHash: _hidden, ...publicColumns } = getTableColumns(users);
const sign = (id: string) => jwt.sign({ sub: id }, need("JWT_SECRET"), { expiresIn: "8h" });
const dummyHash = bcrypt.hashSync("no-such-user", 12);

// the user and its audit record are saved together or not at all
async function createUser({ password, ...data }: z.infer<typeof staff>, actorId?: string) {
  const passwordHash = await bcrypt.hash(password, 12);
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ ...data, passwordHash }).returning(publicColumns);
    await tx.insert(auditLogs).values({ actorId: actorId ?? user.id, action: "USER_CREATED", entity: "user", entityId: user.id, details: { role: user.role } });
    return user;
  });
}

export const router = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, message: { message: "Too many attempts, try again later" } });

router.post("/auth/register", limiter, async (req, res) => {
  const user = await createUser({ ...account.parse(req.body), role: "PATIENT" }); // role is never taken from the client
  res.status(201).json({ token: sign(user.id), user });
});

router.post("/auth/login", limiter, async (req, res) => {
  const { email, password } = z.object({ email: z.string().trim().toLowerCase(), password: z.string() }).parse(req.body);
  const [found] = await db.select().from(users).where(eq(users.email, email));
  const ok = await bcrypt.compare(password, found?.passwordHash ?? dummyHash);
  if (!found?.active || !ok) throw new HttpError(401, "Wrong email or password");
  const { passwordHash, ...user } = found;
  res.json({ token: sign(user.id), user });
});

router.get("/auth/me", allow(), (req, res) => {
  const { passwordHash, ...user } = res.locals.user;
  res.json(user);
});

router.post("/admin/users", allow("ADMIN"), async (req, res) => {
  res.status(201).json(await createUser(staff.parse(req.body), res.locals.user.id));
});

router.get("/admin/audit-logs", allow("ADMIN"), async (req, res) => {
  res.json(await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100));
});
