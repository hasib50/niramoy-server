import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { need } from "./env.js";

let io: Server | undefined;
export function startRealtime(server: HttpServer) {
  io = new Server(server, { cors: { origin: need("CLIENT_URL") } });
  io.on("connection", (socket) => {
    socket.on("watch", (scheduleId: unknown) => { if (typeof scheduleId === "string") socket.join(`schedule:${scheduleId}`); });
  });
}
// only serial numbers are broadcast, never patient names
export const publish = (scheduleId: string, data: object) => io?.to(`schedule:${scheduleId}`).emit("queue", data);
