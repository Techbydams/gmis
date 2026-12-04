/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(student)/requests — add/drop, extra credit, suspension, placement,
// off-campus and other requests, each with its approval chain shown up front (0014).

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Badge, Button, Card, EmptyState, Input, Spinner, Text, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { ApprovalTrail } from "@/components/registration/ApprovalTrail";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import {
  currentPeriod, hasRegistrationEngine, loadChains, loadRegistrationContext, loadRequests, submitRequest, uploadRequestDocument,
  withdrawRequest, type ChainRow, type RegistrationContext, type RequestRow, type RequestType,
} from "@/lib/registration/api";

export default function StudentRequests() {
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string }>();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { showToast } = useToast();

  const [ready, setReady] = useState<boolean | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [chains, setChains] = useState<ChainRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [ctx, setCtx] = useState<RegistrationContext | null>(null);
  const [period, setPeriod] = useState<{ session: string | null; semester: string | null }>({ session: null, semester: null });
  const [type, setType] = useState<RequestType | "">((params.type as RequestType) || "");
  const [reason, setReason] = useState("");
  const [extra, setExtra] = useState("");
  const [add, setAdd] = useState<string[]>([]);
  const [drop, setDrop] = useState<string[]>([]);
  const [doc, setDoc] = useState<{ path: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!db || !user) return;
    if (!(await hasRegistrationEngine(db))) { setReady(false); return; }
    const { data: s } = await db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle();
    const sid = (s as any)?.id ?? null;
    setStudentId(sid);
    const [c, r, p] = await Promise.all([loadChains(db), sid ? loadRequests(db, { studentId: sid }) : Promise.resolve([]), currentPeriod(db)]);
    setChains(c); setRequests(r); setPeriod(p);
    if (p.session && p.semester) setCtx(await loadRegistrationContext(db, p.session, p.semester).catch(() => null));
    setReady(true);
  }, [db, user]);
  useEffect(() => { load(); }, [load]);

  const chain = chains.find((c) => c.request_type === type);
  const selected = new Set(ctx?.selected ?? []);
  const courseOpts = useMemo(() => (ctx?.courses ?? []).map((c) => ({ value: c.id, label: `${c.code} · ${c.name} (${c.credits})` })), [ctx]);
  const addOpts = courseOpts.filter((o) => !selected.has(o.value) && !add.includes(o.value));
  const dropOpts = courseOpts.filter((o) => selected.has(o.value) && !drop.includes(o.value));
  const label = (id: string) => courseOpts.find((o) => o.value === id)?.label ?? id;

  const send = async () => {
    if (!db || !type) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = { session: period.session, semester: period.semester };
      if (type === "add_drop") { payload.add = add; payload.drop = drop; }
      if (type === "extra_credit") payload.extra_credits = Number(extra) || 0;
      await submitRequest(db, type, reason, payload, doc?.path ?? null);
      showToast({ message: "Request sent", variant: "success" });
      setType(""); setReason(""); setExtra(""); setAdd([]); setDrop([]); setDoc(null);
      load();
    } catch (e: any) { showToast({ message: e?.message || "Could not send the request", variant: "error" }); }
    finally { setBusy(false); }
  };

  const attach = async () => {
    if (!db || !studentId) return;
    try { const d = await uploadRequestDocument(db, studentId); if (d) setDoc(d); }
    catch (e: any) { showToast({ message: e?.message || "Upload failed", variant: "error" }); }
  };

  return (
    <AppShell role="student" user={{ name: user?.email?.split("@")[0] || "Student", role: "student" }} schoolName={tenant?.name || ""}
      pageTitle="Requests" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null ? <Spinner size="lg" /> : ready === false ? <UpgradeNotice feature="Requests and approvals" /> : (
          <>
            <Card>
              <Text variant="subtitle" color="primary">New request</Text>
              <View style={{ gap: spacing[3], marginTop: spacing[3] }}>
                <SelectModal label="Type" value={type} onChange={(v) => setType(v as RequestType)}
                  options={chains.map((c) => ({ value: c.request_type, label: c.label }))} />
                {chain ? (
                  <>
                    <View style={[layout.row, { gap: spacing[1], flexWrap: "wrap", alignItems: "center" }]}>
                      <Text variant="micro" color="muted">Goes to:</Text>
                      {chain.steps.map((s, i) => <Badge key={i} label={`${i + 1}. ${s.label}`} variant="outline" size="xs" />)}
                    </View>
                    {type === "add_drop" ? (
                      <>
                        <SelectModal label="Add a course" value="" options={addOpts} onChange={(v) => setAdd([...add, v])} />
                        {add.map((id) => <Button key={id} label={`Remove from adds: ${label(id)}`} size="sm" variant="ghost" onPress={() => setAdd(add.filter((x) => x !== id))} />)}
                        <SelectModal label="Drop a course" value="" options={dropOpts} onChange={(v) => setDrop([...drop, v])} />
                        {drop.map((id) => <Button key={id} label={`Remove from drops: ${label(id)}`} size="sm" variant="ghost" onPress={() => setDrop(drop.filter((x) => x !== id))} />)}
                      </>
                    ) : null}
                    {type === "extra_credit" ? (
                      <Input label="Extra credits needed" value={extra} onChangeText={(v) => setExtra(v.replace(/[^0-9]/g, ""))} keyboardType="number-pad" />
                    ) : null}
                    <Input label="Reason" value={reason} onChangeText={setReason} multiline numberOfLines={3}
                      placeholder="Explain what you need and why" />
                    <View style={[layout.row, { gap: spacing[2], alignItems: "center", flexWrap: "wrap" }]}>
                      <Button label={doc ? "Replace document" : chain.needs_document ? "Attach document (required)" : "Attach document"}
                        size="sm" variant="ghost" onPress={attach} />
                      {doc ? <Text variant="caption" color="muted">{doc.name}</Text> : null}
                    </View>
                    <View style={{ alignSelf: "flex-start" }}>
                      <Button label="Send request" variant="primary" loading={busy} onPress={send}
                        disabled={reason.trim().length < 10 || (chain.needs_document && !doc)} />
                    </View>
                  </>
                ) : null}
              </View>
            </Card>

            <Text variant="subtitle" color="primary">My requests</Text>
            {requests.length === 0 ? <EmptyState icon="nav-approvals" title="No requests yet" description="Requests you send appear here with each approval step." /> :
              requests.map((r) => (
                <Card key={r.id}>
                  <View style={layout.rowBetween}>
                    <Text variant="label" weight="semibold" color="primary">{chains.find((c) => c.request_type === r.request_type)?.label ?? r.request_type}</Text>
                    <Badge label={r.status} variant={({ pending: "blue", approved: "green", rejected: "red", withdrawn: "gray" } as any)[r.status]} size="xs" />
                  </View>
                  <Text variant="caption" color="secondary" style={{ marginTop: spacing[1] }}>{r.reason}</Text>
                  <ApprovalTrail steps={r.approval_steps} current={r.status === "pending" ? r.current_step : null} />
                  {r.status === "pending" ? (
                    <View style={{ alignSelf: "flex-start", marginTop: spacing[2] }}>
                      <Button label="Withdraw" size="sm" variant="ghost" onPress={async () => {
                        try { await withdrawRequest(db!, r.id); load(); } catch (e: any) { showToast({ message: e?.message, variant: "error" }); }
                      }} />
                    </View>
                  ) : null}
                </Card>
              ))}
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
