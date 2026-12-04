/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// What an adviser or admin has to decide (0014): submitted course registrations
// and requests waiting at a step they can act on. RLS limits rows to what the
// caller may see; the RPCs re-check who may decide each step.

import { useCallback, useEffect, useState } from "react";
import { Linking, Platform, View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Badge, Button, Card, EmptyState, Input, Spinner, Text, useToast } from "@/components/ui";
import { ApprovalTrail } from "@/components/registration/ApprovalTrail";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { decideRegistration, decideStep, loadChains, loadRequests, requestDocumentUrl, type ChainRow, type RequestRow } from "@/lib/registration/api";

interface TermRow {
  id: string; session: string; semester: string; total_credits: number; submitted_at: string | null; student_id: string;
  students: { first_name: string; last_name: string; matric_number: string | null; level: string | null } | null;
}

export function ApprovalQueue({ db, role }: { db: SupabaseClient; role: "admin" | "adviser" }) {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [terms, setTerms] = useState<TermRow[]>([]);
  const [courses, setCourses] = useState<Record<string, string[]>>({});
  const [reqs, setReqs] = useState<RequestRow[]>([]);
  const [chains, setChains] = useState<ChainRow[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [t, r, c] = await Promise.all([
      db.from("student_term_registrations").select("id, session, semester, total_credits, submitted_at, student_id, students(first_name, last_name, matric_number, level)")
        .eq("status", "submitted").order("submitted_at").limit(200),
      loadRequests(db, { status: "pending" }).catch(() => [] as RequestRow[]),
      loadChains(db),
    ]);
    const rows = (t.data ?? []) as unknown as TermRow[];
    setTerms(rows); setChains(c);
    // Advisers only see steps they can act on; admins see everything pending.
    setReqs(role === "admin" ? r : r.filter((x) => x.approval_steps.find((s) => s.step_no === x.current_step)?.approver === "adviser"));
    if (rows.length) {
      const { data: regs } = await db.from("semester_registrations").select("student_id, session, courses(course_code)")
        .in("student_id", rows.map((x) => x.student_id)).eq("status", "registered");
      const map: Record<string, string[]> = {};
      for (const g of (regs ?? []) as any[]) (map[`${g.student_id}|${g.session}`] ??= []).push(g.courses?.course_code ?? "");
      setCourses(map);
    }
    setLoading(false);
  }, [db, role]);
  useEffect(() => { load(); }, [load]);

  const act = async (id: string, fn: () => Promise<void>, okMsg: string) => {
    setBusy(id);
    try { await fn(); showToast({ message: okMsg, variant: "success" }); load(); }
    catch (e: any) { showToast({ message: e?.message || "Could not save", variant: "error" }); }
    finally { setBusy(null); }
  };

  const openDoc = async (path: string) => {
    try {
      const url = await requestDocumentUrl(db, path);
      if (Platform.OS === "web") window.open(url, "_blank", "noopener"); else await Linking.openURL(url);
    } catch (e: any) { showToast({ message: e?.message || "Could not open", variant: "error" }); }
  };

  const who = (s: TermRow["students"]) => s ? `${s.first_name} ${s.last_name} · ${s.matric_number ?? ""} · ${s.level ?? ""}` : "—";
  const NoteAndButtons = ({ id, onApprove, onReject }: { id: string; onApprove: () => void; onReject: () => void }) => (
    <View style={[layout.row, { gap: spacing[2], marginTop: spacing[3], flexWrap: "wrap", alignItems: "flex-end" }]}>
      <View style={{ flex: 1, minWidth: 180 }}>
        <Input label="Note (required to decline)" value={notes[id] ?? ""} onChangeText={(v) => setNotes({ ...notes, [id]: v })} />
      </View>
      <Button label="Decline" variant="ghost" size="sm" loading={busy === id} onPress={onReject} />
      <Button label="Approve" variant="primary" size="sm" loading={busy === id} onPress={onApprove} />
    </View>
  );

  if (loading) return <Spinner size="lg" />;
  return (
    <View style={{ gap: spacing[4] }}>
      <Text variant="subtitle" color="primary">Course registrations to approve ({terms.length})</Text>
      {terms.length === 0 ? <EmptyState icon="nav-courses" title="Nothing waiting" description="Submitted course registrations appear here." /> :
        terms.map((t) => (
          <Card key={t.id}>
            <View style={layout.rowBetween}>
              <Text variant="label" weight="semibold" color="primary">{who(t.students)}</Text>
              <Badge label={`${t.total_credits} credits`} variant="blue" size="xs" />
            </View>
            <Text variant="caption" color="muted">{t.session} · {t.semester}</Text>
            <Text variant="caption" color="secondary" style={{ marginTop: spacing[1] }}>{(courses[`${t.student_id}|${t.session}`] ?? []).join(" · ") || "—"}</Text>
            <NoteAndButtons id={t.id}
              onApprove={() => act(t.id, () => decideRegistration(db, t.id, true, notes[t.id] ?? ""), "Registration approved")}
              onReject={() => act(t.id, () => decideRegistration(db, t.id, false, notes[t.id] ?? ""), "Registration returned")} />
          </Card>
        ))}

      <Text variant="subtitle" color="primary">Requests waiting on {role === "admin" ? "you or advisers" : "you"} ({reqs.length})</Text>
      {reqs.length === 0 ? <EmptyState icon="nav-approvals" title="No requests waiting" description="Add/drop, extra credit, suspension and other requests appear here." /> :
        reqs.map((r) => (
          <Card key={r.id}>
            <View style={layout.rowBetween}>
              <Text variant="label" weight="semibold" color="primary">{chains.find((c) => c.request_type === r.request_type)?.label ?? r.request_type}</Text>
              <Text variant="micro" color="muted">{new Date(r.created_at).toLocaleDateString()}</Text>
            </View>
            <Text variant="caption" color="muted">{who(r.students ?? null)}</Text>
            <Text variant="caption" color="secondary" style={{ marginTop: spacing[1] }}>{r.reason}</Text>
            {r.payload?.extra_credits ? <Text variant="caption" color="secondary">Extra credits: {r.payload.extra_credits}</Text> : null}
            {r.attachment_path ? <View style={{ alignSelf: "flex-start" }}><Button label="View document" size="sm" variant="ghost" onPress={() => openDoc(r.attachment_path!)} /></View> : null}
            <ApprovalTrail steps={r.approval_steps} current={r.current_step} />
            <NoteAndButtons id={r.id}
              onApprove={() => act(r.id, () => decideStep(db, r.id, true, notes[r.id] ?? ""), "Step approved")}
              onReject={() => act(r.id, () => decideStep(db, r.id, false, notes[r.id] ?? ""), "Request declined")} />
          </Card>
        ))}
    </View>
  );
}
