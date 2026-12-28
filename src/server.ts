import { app } from "./app.js";
import { need } from "./env.js";

need("JWT_SECRET"); // fail at start, not at the first login
const port = Number(process.env.PORT) || 5000;
app.listen(port, () => console.log(`API running on port ${port}`));
