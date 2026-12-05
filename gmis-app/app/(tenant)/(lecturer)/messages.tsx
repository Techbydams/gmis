/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(lecturer)/messages — reply to parents & guardians (Phase 5).

import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Badge, Card, Text } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote } from "@/components/academic/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { MessageThread } from "@/components/guardians/MessageThread";
import { hasGuardians, listMessages, type GuardianMessage } from "@/lib/guardians/api";
import { PremiumSkeleton } from "@/components/premium/Kit";

interface Thread { key: string; student_id: string; guardian_id: string; last: GuardianMessage; unread: number }

export default function LecturerMessages() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const [ready, setReady] = useState<boolean | null>(null);
  const [lecturerId, setLecturerId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<GuardianMessage[]>([]);
  const [names, setNames] = useState<{ s: Record<string, string>; g: Record<string, string> }>({ s: {}, g: {} });
  const [open, setOpen] = useState<Thread | null>(null);

  useEffect(() => {
    if (!db || !user) return;
    (async () => {
      const ok = await hasGuardians(db);
      setReady(ok);
      if (!ok) return;
      const { data: l } = await db.from("lecturers").select("id").eq("supabase_uid", user.id).maybeSingle();
      const lid = (l as any)?.id ?? null;
      setLecturerId(lid);
      if (!lid) return;
      const all = await listMessages(db, { lecturerId: lid }).catch(() => []);
      setMsgs(all);
      const sIds = [...new Set(all.map((m) => m.student_id))];
      const gIds = [...new Set(all.map((m) => m.guardian_id))];
      const [st, gu] = await Promise.all([
        sIds.length ? db.from("students").select("id, first_name, last_name").in("id", sIds) : Promise.resolve({ data: [] }),
        gIds.length ? db.from("guardians").select("id, full_name").in("id", gIds) : Promise.resolve({ data: [] }),
      ]);
      const s: Record<string, string> = {}; ((st.data ?? []) as any[]).forEach((x) => { s[x.id] = `${x.first_name ?? ""} ${x.last_name ?? ""}`.trim(); });
      const g: Record<string, string> = {}; ((gu.data ?? []) as any[]).forEach((x) => { g[x.id] = x.full_name; });
      setNames({ s, g });
    })();
  }, [db, user, open]);

  const threads = useMemo(() => {
    const m = new Map<string, Thread>();
    for (const x of msgs) {
      const key = `${x.student_id}:${x.guardian_id}`;
      const t = m.get(key) ?? { key, student_id: x.student_id, guardian_id: x.guardian_id, last: x, unread: 0 };
      t.last = x;
      if (x.sender_role === "guardian" && !x.read_at) t.unread += 1;
      m.set(key, t);
    }
    return [...m.values()].sort((a, b) => b.last.created_at.localeCompare(a.last.created_at));
  }, [msgs]);

  return (
    <AppShell role="lecturer" user={{ name: user?.email || "Teacher", role: "lecturer" }} schoolName={tenant?.name || ""}
      pageTitle="Parent messages" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Parent messages" /> : open && lecturerId ? (
          <>
            <Pressable onPress={() => setOpen(null)} accessibilityRole="button">
              <Text variant="label" color="brand">← All conversations</Text>
            </Pressable>
            <MessageThread db={db} me="teacher" studentId={open.student_id} guardianId={open.guardian_id} lecturerId={lecturerId}
              title={`${names.g[open.guardian_id] ?? "Guardian"} · about ${names.s[open.student_id] ?? "learner"}`} />
          </>
        ) : threads.length === 0 ? (
          <Card><EmptyNote icon="user-parent" text="No messages from parents or guardians yet." /></Card>
        ) : (
          <Card>
            <View style={{ gap: spacing[3] }}>
              {threads.map((t) => (
                <Pressable key={t.key} onPress={() => setOpen(t)} accessibilityRole="button" style={[layout.rowBetween, { gap: spacing[3] }]}>
                  <View style={{ flex: 1 }}>
                    <Text variant="label" color="primary">{names.g[t.guardian_id] ?? "Guardian"} · {names.s[t.student_id] ?? "Learner"}</Text>
                    <Text variant="caption" color="muted" numberOfLines={1}>{t.last.body}</Text>
                  </View>
                  {t.unread ? <Badge label={`${t.unread} new`} variant="blue" size="xs" /> : null}
                </Pressable>
              ))}
            </View>
          </Card>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
