/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// The signed-in learner's name, identifier and photo for AppShell (sidebar,
// drawer). Loaded once per session and cached in memory, so every student
// page shows the same identity without its own query.

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";

type ShellUser = { name: string; role: "student"; sub?: string; avatarUrl?: string | null };
const cache = new Map<string, ShellUser>();

export function useStudentShellUser(): ShellUser {
  const { user } = useAuth();
  const { tenantDb } = useTenant();
  const key = user?.id ?? "";
  const fallback: ShellUser = { name: user?.email?.split("@")[0] || "", role: "student" };
  const [me, setMe] = useState<ShellUser>(cache.get(key) ?? fallback);

  useEffect(() => {
    if (!key || !tenantDb || cache.has(key)) return;
    let alive = true;
    tenantDb.from("students").select("*").eq("supabase_uid", key).maybeSingle().then(({ data }: any) => {
      if (!data) return;
      const v: ShellUser = {
        name: `${data.first_name ?? ""} ${data.last_name ?? ""}`.trim() || fallback.name,
        role: "student",
        sub: data.matric_number || data.admission_number || undefined,
        avatarUrl: data.profile_photo ?? null,
      };
      cache.set(key, v);
      if (alive) setMe(v);
    });
    return () => { alive = false; };
  }, [key, tenantDb]);

  return me;
}
