/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Drop-in status strip for the student dashboard: registration step (tertiary,
// migration 0014), fee balance and pending requests. Loads its own data and
// renders nothing on schools without the newer tables or with nothing to say.
//   <StudentStatusStrip db={db} studentId={student.id} />

import { useEffect, useState } from "react";
import { TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text } from "@/components/ui";
import { useTheme } from "@/context/ThemeContext";
import { useTerminology } from "@/hooks/useTerminology";
import { useTenant } from "@/context/TenantContext";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { formatMoney } from "@/lib/helpers";
import { ACCENT, ACCENT_SOFT } from "@/components/dashboard/Kit";
import { radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

interface Item { key: string; label: string; value: string; tone: "accent" | "warn" | "good"; href: string }

const REG_LABEL: Record<string, string> = { draft: "Draft saved", submitted: "Awaiting approval", approved: "Approved", rejected: "Returned to you" };

export function StudentStatusStrip({ db, studentId }: { db: SupabaseClient; studentId: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { tenant } = useTenant();
  const { k12 } = useTerminology();
  const [items, setItems] = useState<Item[]>([]);
  const can = (href: string) => isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[href]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out: Item[] = [];
      const { data: p } = await db.from("org_settings_public").select("current_session, current_semester").limit(1).maybeSingle();
      const session = (p as any)?.current_session ?? null;

      if (!k12 && session && can("/(tenant)/(student)/registration")) {
        const [term, win] = await Promise.all([
          db.from("student_term_registrations").select("status, semester").eq("student_id", studentId).eq("session", session)
            .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
          db.from("academic_windows").select("closes_at").eq("window_type", "course_registration").eq("is_active", true)
            .lte("opens_at", new Date().toISOString()).gt("closes_at", new Date().toISOString()).limit(1).maybeSingle(),
        ]);
        if (!term.error) {
          const st = (term.data as any)?.status as string | undefined;
          if (st) out.push({ key: "reg", label: "Registration", value: REG_LABEL[st] ?? st, tone: st === "approved" ? "good" : st === "rejected" ? "warn" : "accent", href: "/(tenant)/(student)/registration" });
          else if (win.data) out.push({ key: "reg", label: "Registration", value: `Open until ${new Date((win.data as any).closes_at).toLocaleDateString()}`, tone: "warn", href: "/(tenant)/(student)/registration" });
        }
      }

      if (can("/(tenant)/(student)/payments")) {
        const { data: l, error } = await db.rpc("get_student_ledger", { p_student_id: studentId });
        if (!error && l) {
          const due = Math.max(0, Number((l as any).total_charged ?? 0) - Number((l as any).total_paid ?? 0));
          if (Number((l as any).total_charged ?? 0) > 0) out.push({ key: "fees", label: "Fee balance", value: due > 0 ? formatMoney(due) : "Cleared", tone: due > 0 ? "warn" : "good", href: "/(tenant)/(student)/payments" });
        }
      }

      const { count, error: rErr } = await db.from("approval_requests").select("id", { count: "exact", head: true }).eq("student_id", studentId).eq("status", "pending");
      if (!rErr && (count ?? 0) > 0) out.push({ key: "req", label: "Requests", value: `${count} pending`, tone: "accent", href: "/(tenant)/(student)/requests" });

      if (alive) setItems(out);
    })().catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, studentId, k12]);

  if (!items.length) return null;
  const toneColor = (t: Item["tone"]) => t === "good" ? colors.status.success : t === "warn" ? colors.status.warning : ACCENT;

  return (
    <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]} accessibilityRole="summary">
      {items.map((i) => (
        <TouchableOpacity key={i.key} onPress={() => router.push(i.href as any)} activeOpacity={0.75} accessibilityRole="button"
          accessibilityLabel={`${i.label}: ${i.value}`}
          style={{ flexGrow: 1, minWidth: 140, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border.DEFAULT,
            backgroundColor: colors.bg.card, paddingVertical: spacing[3], paddingHorizontal: spacing[4], gap: 2 }}>
          <View style={[layout.row, { gap: spacing[2], alignItems: "center" }]}>
            <View style={{ width: 8, height: 8, borderRadius: radius.full, backgroundColor: i.tone === "accent" ? ACCENT_SOFT : toneColor(i.tone),
              borderWidth: i.tone === "accent" ? 2 : 0, borderColor: ACCENT }} />
            <Text variant="micro" color="muted" weight="medium">{i.label}</Text>
          </View>
          <Text variant="label" weight="bold" style={{ color: toneColor(i.tone) }} numberOfLines={1}>{i.value}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
