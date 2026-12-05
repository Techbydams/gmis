// ============================================================
// GMIS — Keep-Alive Edge Function
// Keeps the Supabase project active on the free tier by
// running a lightweight DB query on a schedule.
// Deploy: supabase functions deploy keep-alive --no-verify-jwt
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (_req: Request): Promise<Response> => {
  const timestamp = new Date().toISOString();

  // Initialize Supabase client using service role key so the
  // health table query works even if RLS is enabled.
  const supabaseUrl     = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    console.error("[keep-alive] Required Supabase environment variables are missing");
    return new Response(
      JSON.stringify({
        status:    "error",
        timestamp,
        db:        "skipped",
        error:     "Supabase environment is not configured",
      }),
      {
        status:  503,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  // Run lightweight query — just fetches 1 row from the health table.
  // This wakes Postgres if it was sleeping and resets the inactivity timer.
  let dbStatus = "ok";
  try {
    const { error } = await supabase
      .from("health")
      .select("id")
      .limit(1);

    if (error) {
      console.error("[keep-alive] DB query error:", error.message);
      dbStatus = `error: ${error.message}`;
    }
  } catch (err) {
    console.error("[keep-alive] Unexpected error:", err);
    dbStatus = `exception: ${String(err)}`;
  }

  const ok = dbStatus === "ok";
  return new Response(
    JSON.stringify({
      status:    ok ? "alive" : "error",
      timestamp,
      db:        dbStatus,
    }),
    {
      status:  ok ? 200 : 503,
      headers: { "Content-Type": "application/json" },
    },
  );
});
