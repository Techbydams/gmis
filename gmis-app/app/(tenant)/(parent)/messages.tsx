/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(parent)/messages — message a child's teachers (Phase 5).

import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Card } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote } from "@/components/academic/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { MessageThread } from "@/components/guardians/MessageThread";
import { hasGuardians, loadMyWards, teachersOfStudent, wardName, type WardLink } from "@/lib/guardians/api";
import { PremiumSkeleton } from "@/components/premium/Kit";

export default function ParentMessages() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const [ready, setReady] = useState<boolean | null>(null);
  const [guardianId, setGuardianId] = useState<string | null>(null);
  const [wards, setWards] = useState<WardLink[]>([]);
  const [ward, setWard] = useState("");
  const [teachers, setTeachers] = useState<{ id: string; full_name: string }[]>([]);
  const [teacher, setTeacher] = useState("");

  useEffect(() => {
    if (!db || !user) return;
    (async () => {
      const ok = await hasGuardians(db);
      setReady(ok);
      if (!ok) return;
      const [{ data: g }, ws] = await Promise.all([
        db.from("guardians").select("id").eq("supabase_uid", user.id).maybeSingle(),
        loadMyWards(db, user.id).catch(() => [] as WardLink[]),
      ]);
      setGuardianId((g as any)?.id ?? null);
      const allowed = ws.filter((w) => w.can_message_teachers);
      setWards(allowed);
      setWard(allowed[0]?.student_id ?? "");
    })();
  }, [db, user]);

  useEffect(() => {
    if (!db || !ward) { setTeachers([]); return; }
    teachersOfStudent(db, ward).then((t) => { setTeachers(t); setTeacher(t[0]?.id ?? ""); }).catch(() => setTeachers([]));
  }, [db, ward]);

  const teacherName = teachers.find((t) => t.id === teacher)?.full_name ?? "";

  return (
    <AppShell role="parent" user={{ name: user?.email || "Parent", role: "parent" }} schoolName={tenant?.name || ""}
      pageTitle="Messages" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Messages" /> : !guardianId || wards.length === 0 ? (
          <Card><EmptyNote icon="user-parent" text={`Messaging is available once the school links you as a guardian with messaging allowed.`} /></Card>
        ) : (
          <>
            {wards.length > 1 && (
              <SelectModal label={terms.learner} value={ward} onChange={setWard}
                options={wards.map((w) => ({ value: w.student_id, label: wardName(w) }))} />
            )}
            {teachers.length === 0 ? (
              <Card><EmptyNote icon="user-parent" text="No teachers are assigned yet." /></Card>
            ) : (
              <>
                <SelectModal label="Teacher" value={teacher} onChange={setTeacher} options={teachers.map((t) => ({ value: t.id, label: t.full_name }))} />
                {teacher ? (
                  <MessageThread key={`${ward}-${teacher}`} db={db} me="guardian" studentId={ward} guardianId={guardianId}
                    lecturerId={teacher} title={`${teacherName} · about ${wardName(wards.find((w) => w.student_id === ward)!)}`} />
                ) : null}
              </>
            )}
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
