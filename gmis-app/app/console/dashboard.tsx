// ============================================================
// GMIS — Platform Console
// Route: /console/dashboard (master DB via `supabase`, never a tenant client)
// Sections: Overview · Applications · Provisioning · Legacy pending ·
//           Schools · Features · Tenant health · Billing ·
//           Categories · Templates
// Every destructive action goes through ConfirmDialog.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated, Image, Linking, Modal, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, TouchableOpacity, View,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";   // master DB
import { formatDate } from "@/lib/helpers";
import { useT } from "@/lib/i18n";
import { useResponsive } from "@/lib/responsive";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import {
  Text, Badge, Button, Card, Input, StatCard, EmptyState,
  SkeletonStatCard, SkeletonListRow,
} from "@/components/ui";
import type { BadgeVariant } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { brand, marketing, radius, spacing } from "@/theme/tokens";
import {
  fetchActivePlatformAdmin,
  fetchCategoriesAdmin,
  fetchPlatformApplications,
  fetchProvisioningJobs,
  fetchSafeOrganizations,
  fetchTemplatesAdmin,
  fetchTenantHealthChecks,
  writePlatformAuditLog,
  fetchSubscriptions,
  fetchBillingEvents,
  fetchPlansAdmin,
  setOrgAccessRpc,
  recordManualSubscriptionRpc,
  type AccessMode,
  type BillingEventRow,
  type OrgSubscriptionRow,
  type PlanAdminRow,
} from "@/lib/phase1/api";
import {
  AccessModePicker, RecordPaymentDialog, SubscriptionSummary, SUB_STATUS_VARIANT, accessModeOf, money,
} from "@/components/platform/AccessControl";
import { PlansPanel } from "@/components/platform/PlansPanel";
import { GroupsPanel } from "@/components/platform/GroupsPanel";
import { isTrustedDocumentUrl } from "@/lib/phase1/documents";
import { PLATFORM_LOGIN } from "@/lib/phase1/routes";
import type {
  AcademicStructureTemplate,
  InstitutionApplicationRow,
  InstitutionCategory,
  InstitutionDocumentRow,
  ProvisioningJobRow,
  SafeOrgProjection,
  TenantHealthCheckRow,
} from "@/lib/phase1/types";
import { ApplicationsPanel } from "@/components/platform/ApplicationsPanel";
import { ProvisioningPanel } from "@/components/platform/ProvisioningPanel";
import { CategoriesPanel } from "@/components/platform/CategoriesPanel";
import { TemplatesPanel } from "@/components/platform/TemplatesPanel";
import { TenantHealthPanel } from "@/components/platform/TenantHealthPanel";
import { PlatformShell, type ConsoleNavItem } from "@/components/platform/PlatformShell";
import { ConfirmDialog, type ConfirmRequest } from "@/components/platform/ConfirmDialog";
import { FadeIn } from "@/components/platform/Motion";
import { TenantStack3D } from "@/components/platform/TenantStack3D";

// ── Types (strictly non-secret master DB projections) ──────
type Org = SafeOrgProjection;
interface Feature { id: string; key: string; label: string; category: string }
interface FeatureToggle { feature_id: string; is_enabled: boolean }
type ProvJob = ProvisioningJobRow & {
  institution_applications?: { name: string; proposed_slug: string; status: string } | null;
};

type Tab =
  | "overview" | "applications" | "provisioning" | "pending"
  | "schools" | "features" | "health" | "billing"
  | "categories" | "templates" | "plans" | "groups";

const ATTENTION_STATUSES = ["submitted", "under_review", "info_required", "approved", "provision_failed"];

const ORG_STATUS: Record<string, { key: string; variant: BadgeVariant }> = {
  approved:  { key: "platform.status.live",      variant: "green" },
  pending:   { key: "platform.status.pending",   variant: "amber" },
  rejected:  { key: "platform.status.rejected",  variant: "red"   },
  locked:    { key: "platform.status.locked",    variant: "red"   },
  suspended: { key: "platform.status.locked",    variant: "red"   },
};
const PAY_STATUS: Record<string, BadgeVariant> = { paid: "green", unpaid: "amber", overdue: "red", trial: "blue" };

const hasTenantDb = (o: Org) => Boolean(o.supabase_url && o.supabase_anon_key);
const titleCase   = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ════════════════════════════════════════════════════════════
export default function PlatformConsole() {
  const router     = useRouter();
  const { t }      = useT();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();

  const [tab,        setTab]        = useState<Tab>("overview");
  const [orgs,       setOrgs]       = useState<Org[]>([]);
  const [features,   setFeatures]   = useState<Feature[]>([]);
  const [toggles,    setToggles]    = useState<FeatureToggle[]>([]);
  const [toggleOrg,  setToggleOrg]  = useState("");
  const [selected,   setSelected]   = useState<Org | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [admin,      setAdmin]      = useState<{ id: string; name: string; email: string } | null>(null);
  const [applications, setApplications] = useState<InstitutionApplicationRow[]>([]);
  const [provJobs,     setProvJobs]     = useState<ProvJob[]>([]);
  const [categories,   setCategories]   = useState<InstitutionCategory[]>([]);
  const [templates,    setTemplates]    = useState<AcademicStructureTemplate[]>([]);
  const [healthChecks, setHealthChecks] = useState<TenantHealthCheckRow[]>([]);
  const [confirm,      setConfirm]      = useState<ConfirmRequest | null>(null);
  // 0013 — null subs = platform DB without subscriptions yet (billing UI hidden)
  const [subs,         setSubs]         = useState<OrgSubscriptionRow[] | null>(null);
  const [events,       setEvents]       = useState<BillingEventRow[]>([]);
  const [plans,        setPlans]        = useState<PlanAdminRow[]>([]);
  const [recordFor,    setRecordFor]    = useState<Org | null>(null);
  const [toast,        setToast]        = useState<{ msg: string; ok?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const adminId = admin?.id ?? null;

  const showToast = useCallback((msg: string, ok = false) => {
    setToast({ msg, ok });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const loadData = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    try {
      const [orgsRes, featRes, appsRes, jobsRes, catsRes, tplsRes, hcRes, subsRes, evRes, plansRes] = await Promise.allSettled([
        fetchSafeOrganizations(),
        supabase.from("features").select("id, key, label, category").order("category"),
        fetchPlatformApplications(),
        fetchProvisioningJobs(),
        fetchCategoriesAdmin(),
        fetchTemplatesAdmin(),
        fetchTenantHealthChecks(),
        fetchSubscriptions(),
        fetchBillingEvents(),
        fetchPlansAdmin(),
      ]);
      if (subsRes.status === "fulfilled") setSubs(subsRes.value);
      if (evRes.status === "fulfilled") setEvents(evRes.value);
      if (plansRes.status === "fulfilled") setPlans(plansRes.value);
      if (orgsRes.status === "fulfilled") setOrgs(orgsRes.value);
      if (featRes.status === "fulfilled" && featRes.value.data) setFeatures(featRes.value.data as Feature[]);
      if (appsRes.status === "fulfilled") setApplications(appsRes.value);
      if (jobsRes.status === "fulfilled") setProvJobs(jobsRes.value);
      if (catsRes.status === "fulfilled") setCategories(catsRes.value);
      if (tplsRes.status === "fulfilled") setTemplates(tplsRes.value);
      if (hcRes.status === "fulfilled") setHealthChecks(hcRes.value);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    fetchActivePlatformAdmin().then((a) => {
      if (!a) { router.replace(PLATFORM_LOGIN as any); return; }
      setAdmin({ id: a.id, name: a.full_name || "Admin", email: a.email });
    });
    return () => { if (toastTimer.current) clearTimeout(toastTimer.current); };
  }, [loadData, router]);

  // ── Derived ───────────────────────────────────────────────
  const liveOrgs     = useMemo(() => orgs.filter((o) => o.status === "approved"), [orgs]);
  const lockedOrgs   = useMemo(() => orgs.filter((o) => o.status === "locked" || o.access_override === "locked"), [orgs]);
  const pendingOrgs  = useMemo(() => orgs.filter((o) => o.status === "pending"), [orgs]);
  const attention    = useMemo(() => applications.filter((a) => ATTENTION_STATUSES.includes(a.status)), [applications]);
  const failedJobs   = useMemo(() => provJobs.filter((j) => j.status === "failed").length, [provJobs]);

  const has0013   = subs !== null;
  const subFor    = (orgId: string) => subs?.find((s) => s.org_id === orgId) ?? null;
  const planFor   = (id?: string | null) => (id ? plans.find((p) => p.id === id) ?? null : null);

  const failMsg = (e: unknown) =>
    e instanceof Error && e.message === "mfa_required" ? t("platform.mfa.required") : t("platform.toast.failed");

  // ── Actions (all confirmed first) ─────────────────────────
  // 0013: the master decision. Automatic = payment decides; Always open; Locked.
  const askAccess = (org: Org, mode: AccessMode) => {
    const label = t(`platform.access.${mode}`);
    setConfirm({
      title:        t("platform.access.confirm_title", { name: org.name, mode: label }),
      message:      t("platform.access.confirm_body"),
      confirmLabel: label,
      tone:         mode === "locked" ? "danger" : mode === "open" ? "success" : "primary",
      icon:         mode === "locked" ? "status-locked" : mode === "open" ? "status-unlocked" : "mk-wallet",
      confirmText:  mode === "locked" ? org.slug : undefined,
      reasonLabel:  mode === "auto" ? undefined : t("platform.access.reason"),
      onConfirm: async (reason) => {
        try {
          await setOrgAccessRpc(org.id, mode, reason);
          showToast(t("platform.access.saved", { name: org.name }), mode !== "locked");
          setSelected(null);
          loadData(true);
        } catch (e) { showToast(failMsg(e)); }
      },
    });
  };

  const recordPayment = async (org: Org, p: { planId: string; cycles: number; reference: string }) => {
    try {
      const r = await recordManualSubscriptionRpc({ orgId: org.id, ...p });
      showToast(t("platform.sub.recorded", { name: org.name, date: formatDate(r.paid_until) }), true);
      setSelected(null);
      loadData(true);
    } catch (e) { showToast(failMsg(e)); }
  };

  // Lock button: 0013 platforms use the access override; older ones (or a
  // school locked the legacy way, status = 'locked') use the status column.
  const askLock = (org: Org) => {
    if (has0013 && org.status === "approved") {
      askAccess(org, org.access_override === "locked" ? "auto" : "locked");
      return;
    }
    const locking = org.status !== "locked";
    setConfirm({
      title:        t(locking ? "platform.lock.title" : "platform.unlock.title", { name: org.name }),
      message:      t(locking ? "platform.lock.message" : "platform.unlock.message"),
      confirmLabel: t(locking ? "platform.lock.action" : "platform.unlock.action"),
      tone:         locking ? "danger" : "success",
      icon:         locking ? "status-locked" : "status-unlocked",
      confirmText:  locking ? org.slug : undefined,
      onConfirm: async () => {
        const { error } = await supabase.from("organizations").update({
          status:      locking ? "locked" : "approved",
          locked_at:   locking ? new Date().toISOString() : null,
          lock_reason: locking ? "Manual lock by platform admin" : null,
        } as any).eq("id", org.id);
        if (error) { showToast(t("platform.toast.failed")); return; }
        await writePlatformAuditLog({ adminId, orgId: org.id, action: locking ? "ORG_LOCKED" : "ORG_UNLOCKED", details: { slug: org.slug } });
        showToast(t(locking ? "platform.toast.locked" : "platform.toast.unlocked", { name: org.name }), !locking);
        setSelected(null);
        loadData(true);
      },
    });
  };

  const askApprove = (org: Org) => {
    if (!hasTenantDb(org)) {
      showToast(t("platform.legacy.no_db"));
      return;
    }
    setConfirm({
      title:        t("platform.approve.title", { name: org.name }),
      message:      t("platform.approve.message", { slug: org.slug }),
      confirmLabel: t("platform.approve.action"),
      tone:         "success",
      icon:         "status-success",
      onConfirm: async () => {
        const { error } = await supabase.from("organizations")
          .update({ status: "approved", approved_at: new Date().toISOString(), approved_by: adminId } as any)
          .eq("id", org.id);
        if (error) { showToast(t("platform.toast.failed")); return; }
        await writePlatformAuditLog({ adminId, orgId: org.id, action: "ORG_APPROVED", details: { slug: org.slug, name: org.name } });
        showToast(t("platform.toast.approved", { name: org.name }), true);
        setSelected(null);
        loadData(true);
      },
    });
  };

  const askReject = (org: Org) => {
    setConfirm({
      title:        t("platform.reject.title", { name: org.name }),
      message:      t("platform.reject.message"),
      confirmLabel: t("platform.reject.action"),
      tone:         "danger",
      reasonLabel:  t("platform.reject.reason"),
      onConfirm: async (reason) => {
        const { error } = await supabase.from("organizations")
          .update({ status: "rejected", rejection_reason: reason } as any)
          .eq("id", org.id);
        if (error) { showToast(t("platform.toast.failed")); return; }
        await writePlatformAuditLog({ adminId, orgId: org.id, action: "ORG_REJECTED", details: { slug: org.slug, reason } });
        showToast(t("platform.toast.rejected", { name: org.name }));
        setSelected(null);
        loadData(true);
      },
    });
  };

  const loadToggles = async (orgId: string) => {
    setToggleOrg(orgId);
    setToggles([]);
    const { data } = await supabase.from("org_feature_toggles").select("feature_id, is_enabled").eq("org_id", orgId);
    if (data) setToggles(data as FeatureToggle[]);
  };

  const isEnabled = (fid: string) => toggles.find((x) => x.feature_id === fid)?.is_enabled ?? true;

  const toggleFeature = async (featureId: string) => {
    const newVal = !isEnabled(featureId);
    // optimistic, rolled back on error
    setToggles((prev) => prev.some((x) => x.feature_id === featureId)
      ? prev.map((x) => x.feature_id === featureId ? { ...x, is_enabled: newVal } : x)
      : [...prev, { feature_id: featureId, is_enabled: newVal }]);
    const { error } = await supabase.from("org_feature_toggles").upsert(
      { org_id: toggleOrg, feature_id: featureId, is_enabled: newVal, toggled_by: adminId, toggled_at: new Date().toISOString() } as any,
      { onConflict: "org_id,feature_id" },
    );
    if (error) {
      setToggles((prev) => prev.map((x) => x.feature_id === featureId ? { ...x, is_enabled: !newVal } : x));
      showToast(t("platform.toast.failed"));
      return;
    }
    await writePlatformAuditLog({ adminId, orgId: toggleOrg || null, action: "ORG_FEATURE_TOGGLED", details: { feature_id: featureId, is_enabled: newVal } });
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace(PLATFORM_LOGIN as any);
  };

  // ── Navigation ────────────────────────────────────────────
  const nav: ConsoleNavItem<Tab>[] = [
    { id: "overview",     label: t("platform.nav.overview"),     icon: "nav-dashboard" },
    { id: "applications", label: t("platform.nav.applications"), icon: "nav-approvals", badge: attention.length, group: t("platform.group.onboarding") },
    { id: "provisioning", label: t("platform.nav.provisioning"), icon: "mk-server",     badge: failedJobs },
    ...(pendingOrgs.length > 0 ? [{ id: "pending" as Tab, label: t("platform.nav.legacy"), icon: "status-pending" as const, badge: pendingOrgs.length }] : []),
    { id: "schools",      label: t("platform.nav.schools"),      icon: "mk-globe",      group: t("platform.group.schools") },
    { id: "groups",       label: t("group.admin.title"),         icon: "mk-network" },
    { id: "features",     label: t("platform.nav.features"),     icon: "mk-options" },
    { id: "health",       label: t("platform.nav.health"),       icon: "mk-pulse" },
    { id: "billing",      label: t("platform.nav.billing"),      icon: "mk-wallet" },
    ...(has0013 ? [{ id: "plans" as Tab, label: t("platform.nav.plans"), icon: "mk-receipt" as const, group: t("platform.group.setup") }] : []),
    { id: "categories",   label: t("platform.nav.categories"),   icon: "mk-layers",     ...(has0013 ? {} : { group: t("platform.group.setup") }) },
    { id: "templates",    label: t("platform.nav.templates"),    icon: "academic-faculty" },
  ];
  const current = nav.find((n) => n.id === tab) ?? nav[0];

  // ── Render ────────────────────────────────────────────────
  return (
    <PlatformShell
      items={nav}
      active={tab}
      onSelect={(id) => setTab(id as Tab)}
      adminName={admin?.name ?? "Admin"}
      adminEmail={admin?.email}
      onSignOut={signOut}
      title={current.label}
    >
      {toast && <ToastBar msg={toast.msg} ok={toast.ok} />}

      <ScrollView
        // Web: grow with content so the document scrolls (full-screen on phones / PWA).
        style={Platform.OS === "web" ? ({ flexGrow: 0, flexShrink: 0, flexBasis: "auto", overflow: "visible" } as object) : styles.fill}
        contentContainerStyle={[styles.content, { padding: pagePadding }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(true); }} tintColor={brand.blue} />}
      >
        <FadeIn motionKey={tab} style={styles.inner}>
          {loading ? (
            <LoadingState />
          ) : (
            <>
              {tab === "overview" && (
                <Overview
                  adminName={admin?.name}
                  live={liveOrgs.length}
                  inReview={attention.length}
                  failed={failedJobs}
                  locked={lockedOrgs.length}
                  attention={attention}
                  recent={orgs.slice(0, 6)}
                  onOpenApplications={() => setTab("applications")}
                  onOpenSchools={() => setTab("schools")}
                  onView={setSelected}
                  onLock={askLock}
                />
              )}

              {tab === "applications" && (
                <ApplicationsPanel applications={applications} onRefresh={() => loadData(true)} onToast={(m, ok) => showToast(m, Boolean(ok))} />
              )}
              {tab === "provisioning" && (
                <ProvisioningPanel jobs={provJobs} onRefresh={() => loadData(true)} onToast={(m, ok) => showToast(m, Boolean(ok))} />
              )}
              {tab === "categories" && (
                <CategoriesPanel adminId={adminId} categories={categories} onRefresh={() => loadData(true)} onToast={(m, ok) => showToast(m, Boolean(ok))} />
              )}
              {tab === "templates" && (
                <TemplatesPanel adminId={adminId} templates={templates} onRefresh={() => loadData(true)} onToast={(m, ok) => showToast(m, Boolean(ok))} />
              )}
              {tab === "health" && (
                <TenantHealthPanel adminId={adminId} orgs={orgs} healthChecks={healthChecks} onRefresh={() => loadData(true)} onToast={(m, ok) => showToast(m, Boolean(ok))} />
              )}

              {tab === "pending" && (
                <>
                  <PageHead title={t("platform.legacy.title")} subtitle={t("platform.legacy.subtitle")} />
                  {pendingOrgs.length === 0 ? (
                    <Card><EmptyState icon="status-success" title={t("platform.legacy.empty")} /></Card>
                  ) : pendingOrgs.map((org, i) => (
                    <FadeIn key={org.id} delay={i * 60}>
                      <PendingOrgCard org={org} onView={() => setSelected(org)} onApprove={() => askApprove(org)} onReject={() => askReject(org)} />
                    </FadeIn>
                  ))}
                </>
              )}

              {tab === "schools" && (
                <SchoolsSection orgs={orgs} onView={setSelected} onLock={askLock} />
              )}

              {tab === "features" && (
                <FeaturesSection
                  orgs={liveOrgs}
                  features={features}
                  toggleOrg={toggleOrg}
                  onPickOrg={loadToggles}
                  isEnabled={isEnabled}
                  onToggle={toggleFeature}
                />
              )}

              {tab === "billing" && (
                <BillingSection
                  orgs={orgs}
                  subs={subs}
                  events={events}
                  plans={plans}
                  onView={setSelected}
                  onLock={askLock}
                />
              )}

              {tab === "groups" && (
                <GroupsPanel orgs={orgs} onToast={(m, ok) => showToast(m, Boolean(ok))} />
              )}

              {tab === "plans" && (
                <PlansPanel adminId={adminId} plans={plans} onRefresh={() => loadData(true)} onToast={(m, ok) => showToast(m, Boolean(ok))} />
              )}
            </>
          )}
        </FadeIn>
      </ScrollView>

      <OrgDetailSheet
        org={selected}
        onClose={() => setSelected(null)}
        onApprove={(o) => askApprove(o)}
        onReject={(o) => askReject(o)}
        onLock={(o) => askLock(o)}
        billing={has0013 && selected ? {
          sub:      subFor(selected.id),
          plan:     planFor(subFor(selected.id)?.plan_id ?? selected.plan_id),
          onAccess: (m) => askAccess(selected, m),
          onRecord: () => setRecordFor(selected),
        } : undefined}
      />
      <RecordPaymentDialog
        visible={!!recordFor}
        orgName={recordFor?.name ?? ""}
        plans={plans}
        defaultPlanId={recordFor ? (subFor(recordFor.id)?.plan_id ?? recordFor.plan_id) : null}
        onClose={() => setRecordFor(null)}
        onSubmit={(p) => recordPayment(recordFor!, p)}
      />
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </PlatformShell>
  );
}

// ════════════════════════════════════════════════════════════
// Sections
// ════════════════════════════════════════════════════════════

function Overview(props: {
  adminName?: string; live: number; inReview: number; failed: number; locked: number;
  attention: InstitutionApplicationRow[]; recent: Org[];
  onOpenApplications: () => void; onOpenSchools: () => void;
  onView: (o: Org) => void; onLock: (o: Org) => void;
}) {
  const { t }      = useT();
  const { colors, isDark } = useTheme();
  const { isDesktop } = useResponsive();
  const hour  = new Date().getHours();
  const greet = t(hour < 12 ? "platform.greet.morning" : hour < 17 ? "platform.greet.afternoon" : "platform.greet.evening");
  const heroBg = Platform.OS === "web"
    ? ({ backgroundImage: `linear-gradient(135deg, ${isDark ? brand.blueAlpha20 : marketing.blueSoft}, ${isDark ? brand.indigoAlpha15 : marketing.indigoSoft})` } as any)
    : { backgroundColor: isDark ? brand.blueAlpha15 : marketing.blueSoft };

  return (
    <>
      <View style={[styles.hero, heroBg, { borderColor: colors.border.brand }]}>
        <View style={styles.fill}>
          <Badge label={t("platform.hero.badge")} variant="brand" size="sm" />
          <Text variant="heading" color="primary" style={styles.heroTitle}>
            {greet}{props.adminName ? `, ${props.adminName.split(" ")[0]}` : ""}
          </Text>
          <Text variant="body" color="secondary">
            {t("platform.hero.summary", { live: props.live, review: props.inReview })}
          </Text>
          <View style={styles.heroActions}>
            <Button label={t("platform.hero.review")} iconLeft="nav-approvals" size="sm" onPress={props.onOpenApplications} />
            <Button label={t("platform.hero.schools")} iconLeft="mk-globe" variant="ghost" size="sm" onPress={props.onOpenSchools} />
          </View>
        </View>
        {isDesktop && <TenantStack3D />}
      </View>

      <View style={styles.stats}>
        {[
          { icon: "mk-globe" as const,       label: t("platform.stat.live"),      value: props.live,     color: "success" as const },
          { icon: "nav-approvals" as const,  label: t("platform.stat.in_review"), value: props.inReview, color: "warning" as const },
          { icon: "mk-server" as const,      label: t("platform.stat.failed"),    value: props.failed,   color: "error" as const },
          { icon: "status-locked" as const,  label: t("platform.stat.locked"),    value: props.locked,   color: "primary" as const },
        ].map((s, i) => (
          <FadeIn key={s.label} delay={80 + i * 70} style={styles.statCell}>
            <StatCard icon={s.icon} label={s.label} value={s.value} color={s.color} />
          </FadeIn>
        ))}
      </View>

      <View style={[styles.split, isDesktop && styles.splitRow]}>
        <Card padding="none" style={styles.fill}>
          <SectionHead title={t("platform.attention.title")} action={t("platform.attention.all")} onAction={props.onOpenApplications} />
          {props.attention.length === 0 ? (
            <EmptyState icon="status-success" title={t("platform.attention.empty")} />
          ) : props.attention.slice(0, 5).map((a, i, arr) => (
            <TouchableOpacity key={a.id} onPress={props.onOpenApplications} activeOpacity={0.75}
              style={[styles.listRow, { borderBottomColor: colors.border.subtle, borderBottomWidth: i < arr.length - 1 ? 1 : 0 }]}>
              <View style={[styles.appIcon, { backgroundColor: brand.blueAlpha10 }]}>
                <Icon name="mk-briefcase" size="sm" color={brand.blue} />
              </View>
              <View style={styles.fill}>
                <Text variant="label" weight="semibold" color="primary" numberOfLines={1}>{a.name}</Text>
                <Text variant="micro" color="muted" numberOfLines={1}>{a.proposed_slug}.gmis.app · {formatDate(a.created_at)}</Text>
              </View>
              <Badge label={titleCase(a.status.replace(/_/g, " "))} variant={a.status === "provision_failed" ? "red" : a.status === "approved" ? "green" : "amber"} size="xs" />
            </TouchableOpacity>
          ))}
        </Card>

        <Card padding="none" style={styles.fill}>
          <SectionHead title={t("platform.recent.title")} action={t("platform.attention.all")} onAction={props.onOpenSchools} />
          {props.recent.length === 0 ? <EmptyState title={t("platform.schools.empty")} /> : props.recent.map((org, i) => (
            <OrgRow key={org.id} org={org} last={i === props.recent.length - 1} onView={() => props.onView(org)} onLock={() => props.onLock(org)} compact />
          ))}
        </Card>
      </View>
    </>
  );
}

function SchoolsSection({ orgs, onView, onLock }: { orgs: Org[]; onView: (o: Org) => void; onLock: (o: Org) => void }) {
  const { t } = useT();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "approved" | "locked" | "pending">("all");
  const list = orgs.filter((o) =>
    (filter === "all" || o.status === filter) &&
    (!q.trim() || `${o.name} ${o.slug} ${o.admin_email ?? ""} ${o.country ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const chips: { id: typeof filter; label: string }[] = [
    { id: "all",      label: t("platform.filter.all") },
    { id: "approved", label: t("platform.status.live") },
    { id: "locked",   label: t("platform.status.locked") },
    { id: "pending",  label: t("platform.status.pending") },
  ];

  return (
    <>
      <PageHead title={t("platform.schools.title")} subtitle={t("platform.schools.subtitle", { count: orgs.length })} />
      <Input iconLeft="ui-search" placeholder={t("platform.schools.search")} value={q} onChangeText={setQ} autoCapitalize="none" />
      <Chips chips={chips} active={filter} onPick={(id) => setFilter(id as typeof filter)} />
      <Card padding="none">
        {list.length === 0 ? <EmptyState icon="ui-search" title={t("platform.schools.none")} /> : list.map((org, i) => (
          <OrgRow key={org.id} org={org} last={i === list.length - 1} onView={() => onView(org)} onLock={() => onLock(org)} />
        ))}
      </Card>
    </>
  );
}

function FeaturesSection({ orgs, features, toggleOrg, onPickOrg, isEnabled, onToggle }: {
  orgs: Org[]; features: Feature[]; toggleOrg: string;
  onPickOrg: (id: string) => void; isEnabled: (fid: string) => boolean; onToggle: (fid: string) => void;
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const { isDesktop } = useResponsive();
  const [q, setQ] = useState("");
  const picked = orgs.find((o) => o.id === toggleOrg);
  // Every category the features table has (student, admin, lecturer, parent, …), in table order.
  const groups = Array.from(new Set(features.map((f) => f.category)));
  const shown  = orgs.filter((o) => !q.trim() || `${o.name} ${o.slug}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      <PageHead title={t("platform.features.title")} subtitle={t("platform.features.subtitle")} />
      <View style={[styles.split, isDesktop && styles.splitRow]}>
        <Card style={isDesktop ? styles.picker : undefined}>
          <Input iconLeft="ui-search" placeholder={t("platform.schools.search")} value={q} onChangeText={setQ} autoCapitalize="none" />
          <ScrollView style={styles.pickerList} nestedScrollEnabled>
            {shown.length === 0 && <Text variant="caption" color="muted">{t("platform.schools.none")}</Text>}
            {shown.map((org) => {
              const on = org.id === toggleOrg;
              return (
                <TouchableOpacity key={org.id} onPress={() => onPickOrg(org.id)} activeOpacity={0.75}
                  style={[styles.pickRow, { borderColor: on ? brand.blue : colors.border.subtle, backgroundColor: on ? brand.blueAlpha10 : "transparent" }]}>
                  <OrgAvatar org={org} size={32} />
                  <Text variant="label" color={on ? "brand" : "primary"} weight={on ? "semibold" : "normal"} style={styles.fill} numberOfLines={1}>{org.name}</Text>
                  {on && <Icon name="ui-check" size="sm" color={brand.blue} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </Card>

        <View style={styles.fill}>
          {!picked ? (
            <Card><EmptyState icon="mk-options" title={t("platform.features.pick")} /></Card>
          ) : (
            <FadeIn motionKey={picked.id}>
              <Card>
                <Text variant="subtitle" color="primary">{picked.name}</Text>
                <Text variant="caption" color="muted" style={styles.gapBottom}>{picked.slug}.gmis.app</Text>
                {groups.map((g) => (
                  <View key={g} style={styles.featureGroup}>
                    <Text variant="micro" color="muted" weight="bold" style={styles.groupLabel}>{t("platform.features.group", { group: g.toUpperCase() })}</Text>
                    {features.filter((f) => f.category === g).map((f) => (
                      <View key={f.id} style={[styles.featureRow, { borderBottomColor: colors.border.subtle }]}>
                        <Text variant="label" color="primary" style={styles.fill}>{f.label}</Text>
                        <Toggle value={isEnabled(f.id)} onChange={() => onToggle(f.id)} label={f.label} />
                      </View>
                    ))}
                  </View>
                ))}
              </Card>
            </FadeIn>
          )}
        </View>
      </View>
    </>
  );
}

// ════════════════════════════════════════════════════════════
// Pieces
// ════════════════════════════════════════════════════════════

function PageHead({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View style={styles.pageHead}>
      <View style={styles.fill}>
        <Text variant="heading" color="primary">{title}</Text>
        {!!subtitle && <Text variant="body" color="secondary" style={styles.subtitle}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.sectionHead, { borderBottomColor: colors.border.subtle }]}>
      <Text variant="subtitle" color="primary" style={styles.fill}>{title}</Text>
      {!!action && (
        <TouchableOpacity onPress={onAction} hitSlop={8} activeOpacity={0.7} style={styles.inlineLink}>
          <Text variant="caption" color="link" weight="semibold">{action}</Text>
          <Icon name="ui-chevron-right" size="xs" color={colors.text.link} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function Chips<T extends string>({ chips, active, onPick }: { chips: { id: T; label: string }[]; active: T; onPick: (id: T) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.chips}>
      {chips.map((c) => {
        const on = c.id === active;
        return (
          <TouchableOpacity key={c.id} onPress={() => onPick(c.id)} activeOpacity={0.75}
            style={[styles.chip, { backgroundColor: on ? brand.blue : colors.bg.card, borderColor: on ? brand.blue : colors.border.DEFAULT }]}>
            <Text variant="caption" weight="semibold" color={on ? "white" : "secondary"}>{c.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Toggle({ value, onChange, label }: { value: boolean; onChange: () => void; label: string }) {
  const reduced = useReducedMotion();
  const { colors } = useTheme();
  const x = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { x.setValue(value ? 1 : 0); return; }
    Animated.spring(x, { toValue: value ? 1 : 0, damping: 18, stiffness: 300, mass: 0.6, useNativeDriver: false }).start();
  }, [value, reduced, x]);
  return (
    <Pressable onPress={onChange} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label} hitSlop={6}>
      <Animated.View style={[styles.toggle, { backgroundColor: x.interpolate({ inputRange: [0, 1], outputRange: [colors.border.strong, brand.blue] }) }]}>
        <Animated.View style={[styles.knob, { backgroundColor: colors.bg.card, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, spacing[5]] }) }] }]} />
      </Animated.View>
    </Pressable>
  );
}

function OrgAvatar({ org, size = 40 }: { org: Org; size?: number }) {
  const [imgErr, setImgErr] = useState(false);
  if (org.logo_url && !imgErr) {
    return <Image source={{ uri: org.logo_url }} style={{ width: size, height: size, borderRadius: radius.md }} onError={() => setImgErr(true)} resizeMode="cover" />;
  }
  return (
    <View style={[styles.initials, { width: size, height: size, backgroundColor: brand.blueAlpha15 }]}>
      <Text variant="caption" weight="bold" color="brand">{org.slug.slice(0, 2).toUpperCase()}</Text>
    </View>
  );
}

function StatusChip({ status }: { status: string }) {
  const { t } = useT();
  const s = ORG_STATUS[status];
  return <Badge label={s ? t(s.key) : titleCase(status)} variant={s?.variant ?? "gray"} size="xs" dot />;
}

function OrgRow({ org, last, onView, onLock, extra, compact }: {
  org: Org; last: boolean; onView: () => void; onLock: () => void; extra?: ReactNode; compact?: boolean;
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const canLock  = org.status === "approved" || org.status === "locked";
  const isLocked = org.status === "locked" || org.access_override === "locked";
  return (
    <View style={[styles.listRow, { borderBottomColor: colors.border.subtle, borderBottomWidth: last ? 0 : 1 }]}>
      <OrgAvatar org={org} size={compact ? 34 : 40} />
      <TouchableOpacity style={styles.fill} onPress={onView} activeOpacity={0.7}>
        <Text variant="label" weight="semibold" color="primary" numberOfLines={1}>{org.name}</Text>
        <Text variant="micro" color="link" numberOfLines={1}>{org.slug}.gmis.app</Text>
        {!compact && !!org.admin_email && <Text variant="micro" color="muted" numberOfLines={1}>{org.admin_email}</Text>}
      </TouchableOpacity>
      <View style={styles.rowActions}>
        {extra}
        <StatusChip status={isLocked ? "locked" : org.status} />
        {!compact && <Button label={t("platform.action.view")} size="xs" variant="ghost" onPress={onView} />}
        {!compact && canLock && (
          <Button
            label={t(isLocked ? "platform.unlock.action" : "platform.lock.action")}
            size="xs"
            variant={isLocked ? "success" : "danger"}
            onPress={onLock}
          />
        )}
      </View>
    </View>
  );
}

function PendingOrgCard({ org, onView, onApprove, onReject }: { org: Org; onView: () => void; onApprove: () => void; onReject: () => void }) {
  const { t } = useT();
  const ready = hasTenantDb(org);
  return (
    <Card style={styles.gapBottom}>
      <View style={styles.pendingHead}>
        <OrgAvatar org={org} size={48} />
        <View style={styles.fill}>
          <Text variant="subtitle" color="primary">{org.name}</Text>
          <Text variant="caption" color="link">{org.slug}.gmis.app</Text>
          <Text variant="micro" color="muted">
            {[org.admin_name, org.state && `${org.state}, ${org.country}`, org.type, formatDate(org.created_at)].filter(Boolean).join(" · ")}
          </Text>
        </View>
      </View>
      {!ready && (
        <View style={styles.warnRow}>
          <Icon name="status-warning" size="sm" color={brand.goldDark} />
          <Text variant="caption" color="secondary" style={styles.fill}>{t("platform.legacy.no_db")}</Text>
        </View>
      )}
      <View style={styles.rowActions}>
        <Button label={t("platform.action.view_docs")} size="sm" variant="ghost" iconLeft="content-file" onPress={onView} />
        <Button label={t("platform.approve.action")} size="sm" variant="success" iconLeft="ui-check" disabled={!ready} onPress={onApprove} />
        <Button label={t("platform.reject.action")} size="sm" variant="danger" onPress={onReject} />
      </View>
    </Card>
  );
}

function OrgDetailSheet({ org, onClose, onApprove, onReject, onLock, billing }: {
  org: Org | null; onClose: () => void; onApprove: (o: Org) => void; onReject: (o: Org) => void; onLock: (o: Org) => void;
  billing?: { sub: OrgSubscriptionRow | null; plan: PlanAdminRow | null; onAccess: (m: AccessMode) => void; onRecord: () => void };
}) {
  const { t } = useT();
  const { colors } = useTheme();
  if (!org) return null;
  const docs: InstitutionDocumentRow[] = (org as unknown as { organization_documents?: InstitutionDocumentRow[] }).organization_documents ?? [];
  const rows: [string, string][] = [
    [t("platform.detail.type"),     org.type || "—"],
    [t("platform.detail.location"), [org.state, org.country].filter(Boolean).join(", ") || "—"],
    [t("platform.detail.phone"),    org.phone || "—"],
    [t("platform.detail.admin"),    org.admin_name || "—"],
    [t("platform.detail.email"),    org.admin_email || "—"],
    [t("platform.detail.database"), hasTenantDb(org) ? t("platform.detail.connected") : t("platform.detail.not_connected")],
    [t("platform.detail.joined"),   formatDate(org.created_at)],
  ];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, styles.sheetWrap]}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg.overlay }]} onPress={onClose} />
        <FadeIn style={[styles.sheet, { backgroundColor: colors.bg.elevated, borderColor: colors.border.DEFAULT }]}>
          <View style={styles.sheetHead}>
            <OrgAvatar org={org} size={48} />
            <View style={styles.fill}>
              <Text variant="title" color="primary" numberOfLines={2}>{org.name}</Text>
              <Text variant="caption" color="link">{org.slug}.gmis.app</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityLabel={t("common.close")}>
              <Icon name="ui-close" size="md" color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
          <StatusChip status={org.status} />

          <ScrollView style={styles.sheetBody} showsVerticalScrollIndicator={false}>
            {billing && org.status === "approved" && (
              <View style={styles.billingBlock}>
                <Text variant="micro" color="muted" weight="bold" style={styles.groupLabel}>{t("platform.access.title").toUpperCase()}</Text>
                <AccessModePicker value={accessModeOf(org.access_override)} onPick={billing.onAccess} />
                {!!org.access_reason && <Text variant="micro" color="muted">{org.access_reason}</Text>}
                <Text variant="micro" color="muted" weight="bold" style={styles.groupLabel}>{t("platform.sub.title").toUpperCase()}</Text>
                <SubscriptionSummary sub={billing.sub} plan={billing.plan} />
                <Button label={t("platform.sub.record")} variant="ghost" size="sm" iconLeft="mk-receipt" onPress={billing.onRecord} />
              </View>
            )}

            {rows.map(([k, v]) => (
              <View key={k} style={[styles.detailRow, { borderBottomColor: colors.border.subtle }]}>
                <Text variant="caption" color="muted">{k}</Text>
                <Text variant="caption" color="primary" weight="semibold" style={styles.detailValue} numberOfLines={2}>{v}</Text>
              </View>
            ))}

            {docs.length > 0 && (
              <>
                <Text variant="micro" color="muted" weight="bold" style={styles.groupLabel}>{t("platform.detail.documents")}</Text>
                {docs.map((doc) => {
                  const trusted = isTrustedDocumentUrl(doc.file_url);
                  return (
                    <TouchableOpacity key={doc.id} disabled={!trusted} activeOpacity={0.7}
                      onPress={() => { if (trusted) void Linking.openURL(doc.file_url as string); }}
                      style={[styles.docRow, { backgroundColor: colors.bg.hover }]}>
                      <Icon name="content-file" size="sm" color={colors.text.secondary} />
                      <Text variant="caption" color="primary" style={styles.fill}>{doc.document_type.replace(/_/g, " ").toUpperCase()}</Text>
                      {trusted && <Icon name="ui-external" size="xs" color={colors.text.link} />}
                    </TouchableOpacity>
                  );
                })}
              </>
            )}
          </ScrollView>

          <View style={styles.sheetActions}>
            {org.status === "pending" && (
              <>
                <Button label={t("platform.approve.action")} variant="success" iconLeft="ui-check" disabled={!hasTenantDb(org)} onPress={() => onApprove(org)} />
                <Button label={t("platform.reject.action")} variant="danger" onPress={() => onReject(org)} />
              </>
            )}
            {(org.status === "locked" || (org.status === "approved" && !billing)) && (
              <Button
                label={t(org.status === "locked" ? "platform.unlock.action" : "platform.lock.action")}
                variant={org.status === "locked" ? "success" : "danger"}
                iconLeft={org.status === "locked" ? "status-unlocked" : "status-locked"}
                onPress={() => onLock(org)}
              />
            )}
          </View>
        </FadeIn>
      </View>
    </Modal>
  );
}

function BillingSection({ orgs, subs, events, plans, onView, onLock }: {
  orgs: Org[]; subs: OrgSubscriptionRow[] | null; events: BillingEventRow[]; plans: PlanAdminRow[];
  onView: (o: Org) => void; onLock: (o: Org) => void;
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const { isDesktop } = useResponsive();
  const live = orgs.filter((o) => o.status === "approved");
  const subOf = (id: string) => subs?.find((s) => s.org_id === id) ?? null;
  const since = Date.now() - 30 * 24 * 3600 * 1000;
  // Revenue per currency (never mix currencies in one total).
  const revenue = new Map<string, number>();
  for (const e of events) {
    if (e.outcome !== "processed" || !e.amount_minor || !e.currency_code) continue;
    if (!/charge\.success|manual\.payment/.test(e.event) || new Date(e.received_at).getTime() < since) continue;
    revenue.set(e.currency_code, (revenue.get(e.currency_code) ?? 0) + e.amount_minor);
  }
  const unitsFor = (cur: string) => plans.find((p) => p.currency_code === cur)?.currency_minor_units ?? 2;
  const paying   = subs ? subs.filter((s) => ["active", "attention", "non_renewing"].includes(s.status)).length : 0;
  const failing  = subs ? subs.filter((s) => s.status === "attention").length : 0;
  const unpaid   = live.filter((o) => !o.access_override && !["active", "attention", "non_renewing"].includes(subOf(o.id)?.status ?? "none")).length;

  return (
    <>
      <PageHead title={t("platform.billing.title")} subtitle={t("platform.billing.subtitle")} />
      <View style={styles.stats}>
        <FadeIn style={styles.statCell}><StatCard icon="mk-wallet"  label={t("platform.sub.status.active")}    value={paying}  color="success" /></FadeIn>
        <FadeIn style={styles.statCell} delay={70}><StatCard icon="status-warning" label={t("platform.sub.status.attention")} value={failing} color="warning" /></FadeIn>
        <FadeIn style={styles.statCell} delay={140}><StatCard icon="status-locked" label={t("platform.sub.status.none")} value={unpaid} color="error" /></FadeIn>
        {[...revenue.entries()].map(([cur, minor], i) => (
          <FadeIn key={cur} style={styles.statCell} delay={210 + i * 70}>
            <StatCard icon="mk-trending" label={`${t("platform.billing.revenue")} · ${cur}`} value={money(minor, cur, unitsFor(cur))} color="brand" />
          </FadeIn>
        ))}
      </View>

      <View style={[styles.split, isDesktop && styles.splitRow]}>
        <Card padding="none" style={styles.fill}>
          {live.length === 0 ? <EmptyState title={t("platform.schools.empty")} /> : live.map((org, i) => {
            const s = subOf(org.id);
            const mode = org.access_override === "open" ? t("platform.access.open") : org.access_override === "locked" ? t("platform.access.locked") : t("platform.access.auto");
            return (
              <OrgRow key={org.id} org={org} last={i === live.length - 1} onView={() => onView(org)} onLock={() => onLock(org)}
                extra={
                  <>
                    <Badge label={mode} variant={org.access_override === "locked" ? "red" : org.access_override === "open" ? "blue" : "gray"} size="xs" />
                    {subs && <Badge label={t(`platform.sub.status.${s?.status ?? "none"}`)} variant={SUB_STATUS_VARIANT[s?.status ?? "none"] ?? "gray"} size="xs" />}
                    {!subs && <Badge label={org.payment_status ? titleCase(org.payment_status) : "—"} variant={PAY_STATUS[org.payment_status ?? ""] ?? "gray"} size="xs" />}
                  </>
                } />
            );
          })}
        </Card>

        {subs && (
          <Card padding="none" style={isDesktop ? styles.eventsCol : undefined}>
            <SectionHead title={t("platform.billing.events")} />
            {events.length === 0 ? <EmptyState icon="mk-receipt" title={t("platform.billing.no_events")} /> : events.slice(0, 15).map((e, i, arr) => {
              const org = orgs.find((o) => o.id === e.org_id);
              return (
                <View key={e.id} style={[styles.listRow, { borderBottomColor: colors.border.subtle, borderBottomWidth: i < arr.length - 1 ? 1 : 0 }]}>
                  <Icon name={e.outcome === "processed" ? "status-success" : e.outcome === "rejected" ? "status-error" : "status-info"} size="sm"
                    color={e.outcome === "processed" ? colors.status.success : e.outcome === "rejected" ? colors.status.error : colors.text.muted} />
                  <View style={styles.fill}>
                    <Text variant="caption" weight="semibold" color="primary" numberOfLines={1}>{org?.name ?? e.event}</Text>
                    <Text variant="micro" color="muted" numberOfLines={1}>{e.event} · {formatDate(e.received_at)}</Text>
                  </View>
                  {!!e.amount_minor && <Text variant="caption" weight="semibold" color="primary">{money(e.amount_minor, e.currency_code, unitsFor(e.currency_code ?? ""))}</Text>}
                </View>
              );
            })}
          </Card>
        )}
      </View>
    </>
  );
}

function ToastBar({ msg, ok }: { msg: string; ok?: boolean }) {
  const { colors } = useTheme();
  return (
    <FadeIn style={[styles.toast, {
      backgroundColor: ok ? colors.status.successBg : colors.status.errorBg,
      borderColor:     ok ? colors.status.successBorder : colors.status.errorBorder,
    }]}>
      <Icon name={ok ? "status-success" : "status-error"} size="sm" color={ok ? colors.status.success : colors.status.error} />
      <Text variant="caption" color={ok ? "success" : "error"} style={styles.fill}>{msg}</Text>
    </FadeIn>
  );
}

function LoadingState() {
  return (
    <>
      <View style={styles.stats}>
        <SkeletonStatCard /><SkeletonStatCard /><SkeletonStatCard /><SkeletonStatCard />
      </View>
      <Card padding="none">
        <SkeletonListRow /><SkeletonListRow /><SkeletonListRow /><SkeletonListRow />
      </Card>
    </>
  );
}

// ════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  fill:        { flex: 1 },
  content:     { flexGrow: 1 },
  inner:       { width: "100%", maxWidth: 1200, alignSelf: "center", gap: spacing[4] },
  pageHead:    { flexDirection: "row", alignItems: "flex-end", gap: spacing[3] },
  subtitle:    { marginTop: spacing[1] },
  hero: {
    flexDirection: "row", alignItems: "center", gap: spacing[4],
    padding: spacing[6], borderRadius: radius["2xl"], borderWidth: 1, overflow: "hidden",
  },
  heroTitle:   { marginTop: spacing[3], marginBottom: spacing[1] },
  heroActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2], marginTop: spacing[4] },
  stats:       { flexDirection: "row", flexWrap: "wrap", gap: spacing[3] },
  statCell:    { flexGrow: 1, flexBasis: 160 },
  split:       { gap: spacing[4] },
  splitRow:    { flexDirection: "row", alignItems: "flex-start" },
  sectionHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing[4], paddingVertical: spacing[3], borderBottomWidth: 1 },
  inlineLink:  { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  listRow:     { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  rowActions:  { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing[2] },
  appIcon:     { width: spacing[8], height: spacing[8], borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  initials:    { borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  chips:       { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  chip:        { paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radius.full, borderWidth: 1 },
  picker:      { width: 320 },
  pickerList:  { maxHeight: 420, marginTop: spacing[2] },
  pickRow:     { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3], borderRadius: radius.lg, borderWidth: 1, marginBottom: spacing[2] },
  featureGroup:{ marginTop: spacing[4] },
  groupLabel:  { letterSpacing: 1, marginBottom: spacing[2], marginTop: spacing[2] },
  featureRow:  { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[3], borderBottomWidth: 1 },
  toggle:      { width: spacing[10] + spacing[1], height: spacing[6], borderRadius: radius.full, padding: 2, justifyContent: "center" },
  knob:        { width: spacing[5], height: spacing[5], borderRadius: radius.full },
  gapBottom:   { marginBottom: spacing[3] },
  pendingHead: { flexDirection: "row", gap: spacing[3], marginBottom: spacing[3] },
  warnRow:     { flexDirection: "row", alignItems: "center", gap: spacing[2], marginBottom: spacing[3] },
  sheetWrap:   { alignItems: "center", justifyContent: "center", padding: spacing[5] },
  sheet:       { width: "100%", maxWidth: 560, maxHeight: "90%", borderRadius: radius["2xl"], borderWidth: 1, padding: spacing[6], gap: spacing[3] },
  sheetHead:   { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  sheetBody:   { flexGrow: 0 },
  detailRow:   { flexDirection: "row", justifyContent: "space-between", gap: spacing[4], paddingVertical: spacing[2], borderBottomWidth: 1 },
  detailValue: { flexShrink: 1, textAlign: "right" },
  docRow:      { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[3], borderRadius: radius.lg, marginBottom: spacing[2] },
  billingBlock:{ gap: spacing[2], marginBottom: spacing[3] },
  eventsCol:   { width: 380 },
  sheetActions:{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2], justifyContent: "flex-end" },
  toast: {
    position: "absolute", top: spacing[3], left: spacing[3], right: spacing[3], zIndex: 50,
    flexDirection: "row", alignItems: "center", gap: spacing[2],
    paddingHorizontal: spacing[4], paddingVertical: spacing[3], borderRadius: radius.lg, borderWidth: 1,
  },
});
