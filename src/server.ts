import { createServer } from "node:http";
import { app } from "./app.js";
import { need } from "./env.js";
import { startRealtime } from "./realtime.js";

need("JWT_SECRET"); // fail at start, not at the first login
const server = createServer(app);
startRealtime(server);
const port = Number(process.env.PORT) || 5000;
server.listen(port, () => console.log(`API running on port ${port}`));
