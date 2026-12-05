// Vercel build step: copy canonical tenant SQL next to the function and create `public/`.
import { cpSync, existsSync, mkdirSync } from "node:fs";
const src = "../../gmis-app/supabase";
mkdirSync("public", { recursive: true });
if (!existsSync(src)) {
  console.error("gmis-app/supabase not found: enable 'Include source files outside of the Root Directory' in Vercel project settings.");
  process.exit(1);
}
mkdirSync("canonical-sql", { recursive: true });
cpSync(`${src}/tenant-setup.sql`, "canonical-sql/tenant-setup.sql");
cpSync(`${src}/migrations`, "canonical-sql/migrations", { recursive: true });
