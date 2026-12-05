/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// GMIS — Group dashboard (Phase 7)
// Route: /group/dashboard. Totals across the group's schools, from the
// group-portal Edge Function (counts and per-currency totals only; no
// individual records ever leave a school). Fees are never converted.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import {
  fetchGroupSummary, fetchMyGroups, rate, totalsOf,
  type GroupSchool, type GroupSummary, type InstitutionGroup,
} from "@/lib/groups/api";
import { buildGroupReportHtml } from "@/lib/groups/report";
import { GROUP_LOGIN } from "@/lib/groups/routes";
import { outputDocument } from "@/lib/print/output";
import { formatCurrency, formatDateTime, formatNumber } from "@/lib/formatters";
import { useT } from "@/lib/i18n";
import { useResponsive } from "@/lib/responsive";
import { Badge, Button, Card, EmptyState, SelectModal, Spinner, StatCard, Text } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export default function GroupDashboard() {
  const router = useRouter();
  const { t, language } = useT();
  const { colors } = useTheme();
  const { pagePadding, isDesktop } = useResponsive();

  const [groups,     setGroups]     = useState<InstitutionGroup[]>([]);
  const [groupId,    setGroupId]    = useState("");
  const [summary,    setSummary]    = useState<GroupSummary | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error,      setError]      = useState("");

  const locale = language === "fr" ? "fr" : undefined;
  const fmt = { locale };

  const load = useCallback(async (id: string, refresh = false) => {
    setError("");
    try {
      setSummary(await fetchGroupSummary(id, refresh));
    } catch {
      setError(t("group.load_failed"));
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    (async () => {
      const list = await fetchMyGroups();
      setGroups(list);
      if (list.length === 0) { setLoading(false); return; }
      setGroupId(list[0].id);
      await load(list[0].id);
    })();
  }, [load]);

  const totals = useMemo(() => totalsOf(summary?.schools ?? []), [summary]);
  const pct = (v: number | null) => (v == null ? t("group.not_recorded") : `${formatNumber(v, fmt)}%`);
  const money = (amount: number, currency: string) => formatCurrency(amount, { currencyCode: currency, locale });
  const lastUpdate = useMemo(() => {
    const times = (summary?.schools ?? []).map((s) => (s.captured_at ? Date.parse(s.captured_at) : 0)).filter(Boolean);
    return times.length ? formatDateTime(new Date(Math.min(...times)), fmt) : null;
  }, [summary]); // eslint-disable-line react-hooks/exhaustive-deps

  const signOut = async () => { await supabase.auth.signOut(); router.replace(GROUP_LOGIN as any); };
  const print = async () => {
    if (!summary) return;
    await outputDocument(buildGroupReportHtml(summary, t, locale), { title: t("group.report_title", { group: summary.group.name }) });
  };

  if (loading) {
    return <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary }]}><Spinner size="lg" /></View>;
  }

  const avgScore = totals.results.scored > 0 ? Math.round((totals.results.weightedScore / totals.results.scored) * 10) / 10 : null;
  const tile = isDesktop ? styles.tileDesktop : styles.tileMobile;

  return (
    <SafeAreaView style={[layout.fill, { backgroundColor: colors.bg.primary }]} edges={["top", "bottom"]}>
      <ScrollView
        contentContainerStyle={[styles.content, { padding: pagePadding }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { if (groupId) { setRefreshing(true); load(groupId, true); } }} />}
      >
        <View style={styles.inner}>
          {/* Header */}
          <View style={[styles.head, { borderBottomColor: colors.border.subtle }]}>
            <View style={layout.fill}>
              <Text variant="micro" color="muted" weight="semibold" style={styles.eyebrow}>{t("group.portal_title")}</Text>
              <Text variant="title" weight="bold" color="primary">{summary?.group.name ?? t("group.portal_title")}</Text>
              {!!summary && (
                <Text variant="caption" color="secondary">
                  {t("group.schools_count", { n: summary.schools.length })}
                  {lastUpdate ? ` · ${t("group.updated", { time: lastUpdate })}` : ""}
                </Text>
              )}
            </View>
            <View style={styles.actions}>
              {!!summary && <Button label={t("group.refresh")} variant="ghost" size="sm" iconLeft="action-refresh"
                loading={refreshing} onPress={() => { setRefreshing(true); load(groupId, true); }} />}
              {!!summary && summary.schools.length > 0 && <Button label={t("group.print")} variant="secondary" size="sm" iconLeft="action-print" onPress={print} />}
              <Button label={t("group.sign_out")} variant="ghost" size="sm" iconLeft="auth-logout" onPress={signOut} />
            </View>
          </View>

          {groups.length > 1 && (
            <SelectModal label={t("group.portal_title")} value={groupId}
              options={groups.map((g) => ({ label: g.name, value: g.id }))}
              onChange={(id) => { setGroupId(id); setLoading(true); load(id); }} />
          )}

          {groups.length === 0 ? (
            <Card><EmptyState icon="mk-network" title={t("group.no_group")} /></Card>
          ) : error ? (
            <Card variant="error"><EmptyState icon="status-error" title={error} actionLabel={t("group.refresh")} onAction={() => load(groupId)} /></Card>
          ) : !summary || summary.schools.length === 0 ? (
            <Card><EmptyState icon="mk-globe" title={t("group.empty_title")} description={t("group.empty_body")} /></Card>
          ) : (
            <>
              {/* KPIs */}
              <View style={styles.grid}>
                <StatCard style={tile} icon="nav-students" color="brand" label={t("group.kpi.learners")}
                  value={formatNumber(totals.learners, fmt)}
                  sub={totals.pending > 0 ? t("group.kpi.pending", { n: totals.pending }) : undefined} />
                <StatCard style={tile} icon="user-lecturer" color="info" label={t("group.kpi.staff")} value={formatNumber(totals.staff, fmt)} />
                <StatCard style={tile} icon="nav-attendance" color="success" label={t("group.kpi.attendance")}
                  value={pct(rate(totals.attendance.present, totals.attendance.marked))} />
                <StatCard style={tile} icon="mk-pulse" color="primary" label={t("group.kpi.staff_attendance")}
                  value={pct(rate(totals.staffAttendance.present, totals.staffAttendance.marked))} />
                <StatCard style={tile} icon="academic-result" color="gold" label={t("group.kpi.pass_rate")}
                  value={pct(rate(totals.results.passed, totals.results.graded))}
                  sub={avgScore != null ? `${t("group.kpi.average")}: ${formatNumber(avgScore, fmt)}%` : undefined} />
                <StatCard style={tile} icon="nav-results" color="warning" label={t("group.kpi.report_cards")}
                  value={formatNumber(totals.reportCards, fmt)}
                  sub={totals.awaitingReview > 0 ? t("group.kpi.review", { n: totals.awaitingReview }) : undefined} />
              </View>

              {/* Fees per currency */}
              <Card>
                <Text variant="label" weight="semibold" color="primary">{t("group.fees_title")}</Text>
                {totals.fees.length === 0 ? (
                  <Text variant="caption" color="muted" style={styles.mt2}>{t("group.fees_none")}</Text>
                ) : (
                  <>
                    {totals.fees.map((f) => (
                      <View key={f.currency_code} style={[styles.feeRow, { borderBottomColor: colors.border.subtle }]}>
                        <Badge label={f.currency_code} variant="blue" size="xs" />
                        <View style={layout.fill}>
                          <Text variant="micro" color="muted">{t("group.fees_30d")}</Text>
                          <Text variant="label" weight="semibold" color="primary">{money(f.collected_30d, f.currency_code)}</Text>
                        </View>
                        <View style={layout.fill}>
                          <Text variant="micro" color="muted">{t("group.fees_365d")}</Text>
                          <Text variant="label" weight="semibold" color="primary">{money(f.collected_365d, f.currency_code)}</Text>
                        </View>
                      </View>
                    ))}
                    <Text variant="micro" color="muted" style={styles.mt2}>{t("group.fees_note")}</Text>
                  </>
                )}
              </Card>

              {/* Learners by stage */}
              {totals.byStage.length > 0 && (
                <Card>
                  <Text variant="label" weight="semibold" color="primary">{t("group.by_stage")}</Text>
                  {totals.byStage.map((b) => {
                    const share = totals.learners > 0 ? b.count / totals.learners : 0;
                    return (
                      <View key={b.stage ?? "_"} style={styles.stageRow}>
                        <View style={layout.rowBetween}>
                          <Text variant="caption" color="secondary">{b.stage ?? t("group.not_placed")}</Text>
                          <Text variant="caption" weight="semibold" color="primary">{formatNumber(b.count, fmt)}</Text>
                        </View>
                        <View style={[styles.bar, { backgroundColor: colors.bg.hover }]}>
                          <View style={[styles.barFill, { width: `${Math.max(2, Math.round(share * 100))}%`, backgroundColor: colors.status.info }]} />
                        </View>
                      </View>
                    );
                  })}
                </Card>
              )}

              {/* Schools */}
              <Text variant="label" weight="semibold" color="primary" style={styles.mt2}>{t("group.schools_title")}</Text>
              {summary.schools.map((s) => <SchoolRow key={s.org_id} school={s} pct={pct} money={money} fmt={fmt} />)}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SchoolRow({ school, pct, money, fmt }: {
  school: GroupSchool; pct: (v: number | null) => string; money: (a: number, c: string) => string; fmt: { locale?: string };
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const m = school.metrics ?? {};
  const r = m.results_365d;
  const hasData = !!m.schema;
  const fees = (m.fees ?? []).map((f) => money(f.collected_365d, f.currency_code)).join(" · ");

  return (
    <Card>
      <View style={styles.schoolHead}>
        <View style={[styles.schoolIcon, { backgroundColor: colors.status.infoBg }]}>
          <Icon name="academic-faculty" size="sm" color={colors.status.info} />
        </View>
        <View style={layout.fill}>
          <Text variant="label" weight="semibold" color="primary">{school.name}</Text>
          <Text variant="micro" color="muted">{school.slug}.gmis.app</Text>
        </View>
        {school.role === "flagship" && <Badge label={t("group.flagship")} variant="gold" size="xs" />}
      </View>
      {school.status !== "ok" && (
        <View style={[styles.warn, { backgroundColor: colors.status.warningBg }]}>
          <Icon name="status-warning" size="xs" color={colors.status.warning} />
          <Text variant="micro" color="secondary" style={layout.fill}>{t("group.unavailable")}</Text>
        </View>
      )}
      {!hasData ? (
        <Text variant="caption" color="muted" style={styles.mt2}>{t("group.no_data")}</Text>
      ) : (
        <View style={styles.metrics}>
          <Metric label={t("group.col.learners")} value={formatNumber(m.students?.active ?? 0, fmt)} />
          <Metric label={t("group.col.staff")} value={formatNumber(m.staff?.active ?? 0, fmt)} />
          <Metric label={t("group.col.attendance")} value={pct(rate(m.attendance_30d?.present ?? 0, m.attendance_30d?.marked ?? 0))} />
          <Metric label={t("group.col.pass_rate")} value={pct(rate(r?.passed ?? 0, r?.graded ?? 0))} />
          <Metric label={t("group.col.fees_365d")} value={fees || "—"} wide />
        </View>
      )}
    </Card>
  );
}

function Metric({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <View style={wide ? styles.metricWide : styles.metric}>
      <Text variant="micro" color="muted">{label}</Text>
      <Text variant="caption" weight="semibold" color="primary">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content:     { flexGrow: 1 },
  inner:       { width: "100%", maxWidth: 1100, alignSelf: "center", gap: spacing[4] },
  head:        { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: spacing[3], paddingBottom: spacing[4], borderBottomWidth: 1 },
  eyebrow:     { textTransform: "uppercase", letterSpacing: 1 },
  actions:     { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  grid:        { flexDirection: "row", flexWrap: "wrap", gap: spacing[3] },
  tileDesktop: { flexBasis: "31%", flexGrow: 1 },
  tileMobile:  { flexBasis: "46%", flexGrow: 1 },
  feeRow:      { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[3], borderBottomWidth: 1 },
  stageRow:    { marginTop: spacing[3], gap: spacing[1] },
  bar:         { height: 6, borderRadius: radius.full, overflow: "hidden" },
  barFill:     { height: 6, borderRadius: radius.full },
  schoolHead:  { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  schoolIcon:  { width: 36, height: 36, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  warn:        { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[2], borderRadius: radius.md, marginTop: spacing[3] },
  metrics:     { flexDirection: "row", flexWrap: "wrap", gap: spacing[4], marginTop: spacing[3] },
  metric:      { minWidth: 90 },
  metricWide:  { minWidth: 160, flexGrow: 1 },
  mt2:         { marginTop: spacing[2] },
});
