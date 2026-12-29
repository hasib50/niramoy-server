import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import { ZodError } from "zod";
import { need } from "./env.js";
import { HttpError } from "./http.js";
import { router } from "./modules/users.js";
import { router as booking } from "./modules/appointments.js";
import { router as queue } from "./modules/queue.js";

export const app = express();
app.set("trust proxy", 1);
app.use(helmet(), cors({ origin: need("CLIENT_URL") }), express.json({ limit: "100kb" }));
app.get("/health", (req, res) => { res.json({ ok: true }); });
app.use("/api", router, booking, queue);
app.use((req, res) => { res.status(404).json({ message: "Not found" }); });

const onError: ErrorRequestHandler = (err, req, res, next) => {
  const code = err.code ?? err.cause?.code;
  if (err instanceof ZodError) return void res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
  if (err instanceof HttpError) return void res.status(err.status).json({ message: err.message });
  if (code === "23505") {
    const messages: Record<string, string> = { one_patient_per_serial: "This serial was just booked, choose another", one_serial_per_patient: "You already have a serial in this schedule", schedule_doctor_start: "Doctor already has a schedule at this time" };
    return void res.status(409).json({ message: messages[err.cause?.constraint] ?? "Email or phone is already registered" });
  }
  if (err.type === "entity.parse.failed") return void res.status(400).json({ message: "Invalid JSON" });
  console.error(err);
  res.status(500).json({ message: "Something went wrong" });
};
app.use(onError);
