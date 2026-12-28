import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db } from "./db/client.js";
import { users, role } from "./db/schema.js";
import { need } from "./env.js";

export type Role = (typeof role.enumValues)[number];
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// role and active flag come from the database, so disabling a user works immediately
export const allow = (...roles: Role[]) => async (req: Request, res: Response, next: NextFunction) => {
  let id: string;
  try {
    id = (jwt.verify(req.headers.authorization?.replace("Bearer ", "") ?? "", need("JWT_SECRET")) as { sub: string }).sub;
  } catch { throw new HttpError(401, "Please log in again"); }
  const [user] = await db.select().from(users).where(eq(users.id, id));
  if (!user?.active) throw new HttpError(401, "This account is not active");
  if (roles.length && !roles.includes(user.role)) throw new HttpError(403, "You are not allowed to do this");
  res.locals.user = user;
  next();
};
