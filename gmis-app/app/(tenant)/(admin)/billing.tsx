// ============================================================
// GMIS — School subscription (admin only)
// Route: /(tenant)/(admin)/billing
// The school's own GMIS plan: status, usage against plan limits,
// choose/renew a plan (Paystack keeps the card and renews it
// automatically), turn auto-renewal off. When the portal is
// restricted, admins land here; everyone else sees a neutral notice.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useCallback, useEffect, useMemo, useState } from "react";
import { View, ScrollView, StyleSheet, TouchableOpacity, RefreshControl } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth }       from "@/context/AuthContext";
import { useTenant }     from "@/context/TenantContext";
import { useTheme }      from "@/context/ThemeContext";
import { getTenantClient } from "@/lib/supabase";
import { useResponsive } from "@/lib/responsive";
import { useT }          from "@/lib/i18n";
import { formatCurrencyFromMinor, formatDate } from "@/lib/formatters";
import {
  cancelAutoRenew, clearOrgCache, fetchBillingStatus, startSubscription, verifySubscriptionPayment,
  type BillingPlan, type BillingStatus,
} from "@/lib/billing/api";
import { AppShell } from "@/components/layout";
import { Text, Card, Badge, Button, Spinner, EmptyState, useToast } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { brand, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

const CYCLES = ["monthly", "quarterly", "biannual", "yearly"] as const;

export default function SchoolBilling() {
  const router  = useRouter();
  const params  = useLocalSearchParams<{ reference?: string; trxref?: string }>();
  const { user, signOut } = useAuth();
  const { tenant, slug, setTenantSlug } = useTenant();
  const { colors } = useTheme();
  const { pagePadding, isDesktop } = useResponsive();
  const { t } = useT();
  const { showToast } = useToast();

  const db = useMemo(() => tenant && slug ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug) : null, [tenant, slug]);
  const [status,  setStatus]  = useState<BillingStatus | null>(null);
  const [error,   setError]   = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy,    setBusy]    = useState<string | null>(null);
  const [cycle,   setCycle]   = useState<string>("yearly");

  const load = useCallback(async () => {
    if (!db || !slug) return;
    setError(null);
    try {
      const s = await fetchBillingStatus(db, slug);
      setStatus(s);
      const cycles = new Set(s.plans.map((p) => p.billing_cycle));
      setCycle((c) => cycles.has(c) ? c : (s.subscription?.cycle && cycles.has(s.subscription.cycle) ? s.subscription.cycle : [...cycles][0] ?? "yearly"));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("billing.error"));
    } finally {
      setLoading(false);
    }
  }, [db, slug, t]);

  const reopen = useCallback(async () => {
    if (!slug) return;
    await clearOrgCache(slug);
    await setTenantSlug(slug);
  }, [slug, setTenantSlug]);

  // Back from Paystack: confirm straight away (the webhook also does it).
  useEffect(() => {
    const ref = String(params.reference || params.trxref || "");
    if (!db || !slug || !ref) { void load(); return; }
    (async () => {
      setBusy("verify");
      try {
        const r = await verifySubscriptionPayment(db, slug, ref);
        showToast({ message: r.message, variant: r.paid ? "success" : "info" });
        if (r.paid) await reopen();
      } catch (e) {
        showToast({ message: e instanceof Error ? e.message : t("billing.error"), variant: "error" });
      } finally {
        setBusy(null);
        router.setParams({ reference: undefined, trxref: undefined } as any);
        void load();
      }
    })();
  }, [db, slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (plan: BillingPlan) => {
    if (!db || !slug) return;
    setBusy(plan.id);
    try { await startSubscription(db, slug, plan.id); }
    catch (e) { showToast({ message: e instanceof Error ? e.message : t("billing.error"), variant: "error" }); setBusy(null); }
  };

  const cancel = async () => {
    if (!db || !slug) return;
    setBusy("cancel");
    try { const r = await cancelAutoRenew(db, slug); showToast({ message: r.message, variant: "success" }); await load(); }
    catch (e) { showToast({ message: e instanceof Error ? e.message : t("billing.error"), variant: "error" }); }
    finally { setBusy(null); }
  };

  const money = (minor: number, currency: string, units: number) =>
    formatCurrencyFromMinor(minor, { currencyCode: currency, currencyMinorUnits: units, locale: tenant?.config?.locale ?? null, timezone: null, dateFormat: null } as any);

  const restricted = status?.access === "restricted";
  const plansInCycle = (status?.plans ?? []).filter((p) => p.billing_cycle === cycle);
  const cyclesAvailable = CYCLES.filter((c) => (status?.plans ?? []).some((p) => p.billing_cycle === c));
  const sub = status?.subscription;

  return (
    <AppShell
      role="admin"
      user={{ name: user?.email || "Admin", role: "admin" }}
      schoolName={tenant?.name || ""}
      pageTitle={t("billing.title")}
      onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}
    >
      <ScrollView
        style={[layout.fill, { backgroundColor: colors.bg.primary }]}
        contentContainerStyle={[styles.content, { padding: pagePadding }]}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={brand.blue} />}
      >
        <View style={styles.inner}>
          {loading || busy === "verify" ? (
            <View style={[layout.centred, styles.pad]}><Spinner size="lg" label={busy === "verify" ? t("billing.confirming") : t("common.loading")} /></View>
          ) : error ? (
            <Card><EmptyState variant="error" title={t("billing.error")} description={error} actionLabel={t("common.retry")} onAction={load} /></Card>
          ) : status && (
            <>
              {/* Status banner */}
              <Card variant={restricted ? (status.reason === "locked" ? "error" : "warning") : "success"}>
                <View style={styles.bannerRow}>
                  <Icon name={restricted ? "status-locked" : "status-success"} size="lg"
                    color={restricted ? (status.reason === "locked" ? colors.status.error : colors.status.warning) : colors.status.success} />
                  <View style={layout.fill}>
                    <Text variant="subtitle" color="primary">{t(`billing.reason.${status.reason}.title`)}</Text>
                    <Text variant="body" color="secondary">
                      {t(`billing.reason.${status.reason}.body`, { days: status.graceDays })}
                    </Text>
                  </View>
                </View>
              </Card>

              {/* Current subscription + usage */}
              <View style={[styles.split, isDesktop && styles.row]}>
                <Card style={layout.fill}>
                  <Text variant="label" color="muted" weight="bold">{t("billing.current")}</Text>
                  <Text variant="title" color="primary" style={styles.gapTop}>{status.plan?.name ?? t("billing.no_plan")}</Text>
                  {sub?.periodEnd && (
                    <Text variant="body" color="secondary">
                      {t(sub.autoRenew ? "billing.renews_on" : "billing.paid_until", { date: formatDate(sub.periodEnd) })}
                    </Text>
                  )}
                  {sub?.status === "attention" && (
                    <Badge label={t("billing.card_failed")} variant="red" size="sm" style={styles.gapTop} />
                  )}
                  {sub?.autoRenew && (
                    <Button label={t("billing.stop_renewal")} variant="ghost" size="sm" loading={busy === "cancel"} onPress={cancel} style={styles.gapTop} />
                  )}
                </Card>
                <Card style={layout.fill}>
                  <Text variant="label" color="muted" weight="bold">{t("billing.usage")}</Text>
                  <UsageBar label={t("billing.students")} used={status.usage.students} max={status.plan?.maxStudents ?? null} />
                  <UsageBar label={t("billing.staff")}    used={status.usage.staff}    max={status.plan?.maxStaff ?? null} />
                </Card>
              </View>

              {/* Plans */}
              {status.reason !== "locked" && status.reason !== "complimentary" && (
                <>
                  <Text variant="title" color="primary">{t("billing.choose")}</Text>
                  <Text variant="body" color="secondary" style={styles.minusTop}>{t("billing.choose_body")}</Text>
                  <View style={styles.chips}>
                    {cyclesAvailable.map((c) => (
                      <TouchableOpacity key={c} onPress={() => setCycle(c)} activeOpacity={0.75}
                        style={[styles.chip, { backgroundColor: c === cycle ? brand.blue : colors.bg.card, borderColor: c === cycle ? brand.blue : colors.border.DEFAULT }]}>
                        <Text variant="caption" weight="semibold" color={c === cycle ? "white" : "secondary"}>{t(`billing.cycle.${c}`)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {!status.billingConfigured && (
                    <Card variant="info"><Text variant="body" color="secondary">{t("billing.offline")}</Text></Card>
                  )}
                  <View style={styles.plans}>
                    {plansInCycle.map((p) => {
                      const current = status.plan?.id === p.id && status.access === "open";
                      const tooSmall = p.max_students != null && status.usage.students > p.max_students;
                      return (
                        <Card key={p.id} variant={current ? "brand" : "default"} style={styles.plan}>
                          <Text variant="subtitle" color="primary">{p.name}</Text>
                          <Text variant="heading" color="primary" style={styles.gapTop}>{money(p.price_minor, p.currency_code, p.currency_minor_units)}</Text>
                          <Text variant="caption" color="muted">{t(`billing.per.${p.billing_cycle}`)}</Text>
                          <View style={styles.limits}>
                            <Limit icon="user-student" text={p.max_students != null ? t("billing.up_to_students", { n: p.max_students }) : t("billing.unlimited_students")} />
                            <Limit icon="user-lecturer" text={p.max_lecturers != null ? t("billing.up_to_staff", { n: p.max_lecturers }) : t("billing.unlimited_staff")} />
                          </View>
                          <Button
                            label={current ? t("billing.renew") : tooSmall ? t("billing.too_small") : t("billing.choose_plan")}
                            variant={current ? "ghost" : "primary"}
                            full
                            disabled={tooSmall || !status.billingConfigured || (busy !== null && busy !== p.id)}
                            loading={busy === p.id}
                            onPress={() => choose(p)}
                          />
                        </Card>
                      );
                    })}
                  </View>
                  <Text variant="caption" color="muted">{t("billing.secure_note")}</Text>
                </>
              )}
            </>
          )}
        </View>
      </ScrollView>
    </AppShell>
  );
}

function UsageBar({ label, used, max }: { label: string; used: number; max: number | null }) {
  const { colors } = useTheme();
  const pct  = max ? Math.min(1, used / Math.max(1, max)) : 0;
  const over = max != null && used > max;
  const near = max != null && pct >= 0.9;
  return (
    <View style={styles.usage}>
      <View style={layout.rowBetween}>
        <Text variant="label" color="primary">{label}</Text>
        <Text variant="label" color={over ? "error" : "secondary"} weight="semibold">{max != null ? `${used} / ${max}` : String(used)}</Text>
      </View>
      {max != null && (
        <View style={[styles.track, { backgroundColor: colors.bg.hover }]}>
          <View style={[styles.fillBar, { width: `${Math.round(pct * 100)}%`, backgroundColor: over ? colors.status.error : near ? colors.status.warning : brand.blue }]} />
        </View>
      )}
    </View>
  );
}

function Limit({ icon, text }: { icon: "user-student" | "user-lecturer"; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.limitRow}>
      <Icon name={icon} size="sm" color={colors.text.secondary} />
      <Text variant="caption" color="secondary">{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content:   { flexGrow: 1 },
  inner:     { width: "100%", maxWidth: 1100, alignSelf: "center", gap: spacing[4] },
  pad:       { paddingVertical: spacing[12] },
  bannerRow: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  split:     { gap: spacing[4] },
  row:       { flexDirection: "row" },
  gapTop:    { marginTop: spacing[2] },
  minusTop:  { marginTop: -spacing[3] },
  chips:     { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  chip:      { paddingHorizontal: spacing[4], paddingVertical: spacing[2], borderRadius: radius.full, borderWidth: 1 },
  plans:     { flexDirection: "row", flexWrap: "wrap", gap: spacing[4] },
  plan:      { flexGrow: 1, flexBasis: 240, gap: spacing[1] },
  limits:    { gap: spacing[2], marginVertical: spacing[4] },
  limitRow:  { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  usage:     { marginTop: spacing[3], gap: spacing[2] },
  track:     { height: spacing[2], borderRadius: radius.full, overflow: "hidden" },
  fillBar:   { height: "100%", borderRadius: radius.full },
});
