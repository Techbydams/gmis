// Vercel function entry. Build first (npm run build); see deploy/README.md.
import { createVercelHandler } from "../dist/src/vercel/handler.js";
const handler = createVercelHandler();
export default (req, res) => handler(req, res);
