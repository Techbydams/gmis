// ============================================================
// GMIS — Digital Clearance (university)
// Progress ring hero, one row per office, and the next step to take.
// Offices mark items in clearance_items for the school's current session.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useMemo } from "react";
import { View, ScrollView, RefreshControl } from "react-native";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { formatDate } from "@/lib/helpers";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { useStudentShellUser } from "@/hooks/useStudentShellUser";
import { Text } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { AppShell } from "@/components/layout";
import { useResponsive } from "@/lib/responsive";
import { ACCENT, Reveal, GradientHero, ProgressRing, ListCard, ListItem, Glass, SectionHead, PremiumSkeleton, toneColor } from "@/components/premium/Kit";
import { light, marketing, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

interface ClearanceItem { id: string; department: string; status: string; cleared_by: string | null; notes: string | null; session: string; updated_at: string }

const OFFICES: { key: string; label: string; icon: IconName; desc: string }[] = [
  { key: "library", label: "Library",    icon: "nav-courses",    desc: "Return borrowed books and clear any fines" },
  { key: "fees",    label: "Bursary",    icon: "nav-payments",   desc: "All fees paid and confirmed" },
  { key: "hostel",  label: "Hostel",     icon: "nav-home",       desc: "Return your room key and clear hostel charges" },
  { key: "lab",     label: "Laboratory", icon: "nav-ai",         desc: "Return lab equipment and clear lab fees" },
  { key: "sports",  label: "Sports",     icon: "content-trophy", desc: "Return sports equipment and clear dues" },
];

export default function Clearance() {
  const { user } = useAuth();
  const { tenant, slug } = useTenant();
  const { pagePadding } = useResponsive();
  const shellUser = useStudentShellUser();
  const db = useMemo(() => tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null, [tenant, slug]);

  const [items, setItems] = useState<ClearanceItem[]>([]);
  const [session, setSession] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    if (!db || !user) return;
    try {
      const [{ data: s }, { data: p }] = await Promise.all([
        db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle(),
        db.from("org_settings_public").select("current_session").limit(1).maybeSingle(),
      ]);
      const ses = (p as any)?.current_session ?? "";
      setSession(ses);
      if (!s) return;
      let q = db.from("clearance_items").select("*").eq("student_id", (s as any).id);
      if (ses) q = q.eq("session", ses);
      const { data } = await q;
      setItems((data || []) as ClearanceItem[]);
    } finally { setLoading(false); setRefreshing(false); }
  };
  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !loading });

  const statusOf = (k: string) => items.find((i) => i.department === k);
  const cleared  = OFFICES.filter((o) => statusOf(o.key)?.status === "cleared").length;
  const pct      = Math.round((cleared / OFFICES.length) * 100);
  const nextUp   = OFFICES.find((o) => statusOf(o.key)?.status !== "cleared");

  return (
    <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url} pageTitle="Digital Clearance">
      <ScrollView style={{ backgroundColor: light.bg.primary }} contentContainerStyle={{ padding: pagePadding, gap: spacing[6], paddingBottom: spacing[12] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={ACCENT} />}>
        {loading ? <PremiumSkeleton /> : (
          <>
            <Reveal>
              <GradientHero minHeight={140}>
                <View style={[layout.row, { gap: spacing[5] }]}>
                  <ProgressRing value={pct} onBrand size={104} />
                  <View style={{ flex: 1 }}>
                    <Text variant="title" color="white">{pct === 100 ? "Fully cleared" : "Clearance in progress"}</Text>
                    <Text variant="caption" style={{ color: marketing.onBrandSoft, marginTop: spacing[1] }}>
                      {pct === 100 ? "Every office has signed off." : `${cleared} of ${OFFICES.length} offices done${session ? ` · ${session}` : ""}. Complete all steps to get your clearance certificate.`}
                    </Text>
                  </View>
                </View>
              </GradientHero>
            </Reveal>

            <Reveal index={1}>
              <ListCard>
                {OFFICES.map((o) => {
                  const it = statusOf(o.key);
                  const st = it?.status === "cleared" ? "good" : it?.status === "rejected" ? "bad" : "warn";
                  const label = it?.status === "cleared" ? `Approved ${it.updated_at ? formatDate(it.updated_at) : ""}`.trim()
                              : it?.status === "rejected" ? `Returned${it.notes ? `: ${it.notes}` : ""}` : "Pending review";
                  return (
                    <ListItem key={o.key} icon={o.icon} iconTone={st} title={o.label} subtitle={`${label} · ${o.desc}`}
                      right={<Icon name={st === "good" ? "status-success" : st === "bad" ? "status-error" : "status-pending"} size="md" color={toneColor(st)} filled={st === "good"} />} />
                  );
                })}
              </ListCard>
            </Reveal>

            {nextUp ? (
              <Reveal index={2}>
                <SectionHead title="Next step" />
                <Glass>
                  <View style={[layout.row, { gap: spacing[3] }]}>
                    <Icon name={nextUp.icon} size="xl" color={ACCENT} />
                    <View style={{ flex: 1 }}>
                      <Text variant="label" weight="bold" color="primary">Visit the {nextUp.label} office</Text>
                      <Text variant="caption" color="muted">{nextUp.desc}.</Text>
                    </View>
                  </View>
                </Glass>
              </Reveal>
            ) : null}
          </>
        )}
      </ScrollView>
    </AppShell>
  );
}
