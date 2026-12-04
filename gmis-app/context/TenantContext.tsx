// ============================================================
// GMIS — Tenant Context (Hardened Phase 0)
//
// Reads public organization data via `org_public` view,
// hydrates Master entitlements via `get_tenant_features()` RPC,
// merges campus `disabled_modules` from `org_settings_public`,
// and preserves single-query fast paths for find-school.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase, getTenantClient } from "@/lib/supabase";
import { getTenantSlug } from "@/lib/helpers";
import { setActiveLocaleConfig } from "@/lib/formatters";
import type { TenantInfo, Organization, InstitutionConfig } from "@/types";

const STORED_SLUG_KEY = "gmis:org_slug";
const STORED_ORG_KEY  = (slug: string) => `gmis:org_cache:${slug}`;
const ORG_CACHE_TTL   = 15 * 60 * 1000; // 15 minutes

interface TenantContextType {
  tenant:          TenantInfo | null;
  slug:            string | null;
  loading:         boolean;
  error:           string | null;
  isMainPlatform:  boolean;
  tenantDb:        SupabaseClient | null;
  tenantClient:    SupabaseClient | null;
  setTenantSlug:   (slug: string) => Promise<void>;
  setTenantFromOrg: (org: Organization) => Promise<void>;
  refreshFeatures: () => Promise<void>;
  clearTenant:     () => void;
}

const TenantContext = createContext<TenantContextType>({
  tenant: null, slug: null, loading: true,
  error: null, isMainPlatform: true,
  tenantDb: null, tenantClient: null,
  setTenantSlug: async () => {},
  setTenantFromOrg: async () => {},
  refreshFeatures: async () => {},
  clearTenant: () => {},
});

async function fetchEntitlements(
  orgId: string | undefined,
  tenantClient: SupabaseClient,
): Promise<{
  masterFeatures: string[];
  disabledModules: string[];
  features: string[];
  featuresLoaded: boolean;
  config?: InstitutionConfig;
}> {
  let masterFeatures: string[] = [];
  let featuresLoaded = false;
  let disabledModules: string[] = [];

  if (orgId) {
    // Primary Phase 0 RPC
    const { data: rpcData, error: rpcErr } = await supabase.rpc("get_tenant_features", {
      p_org_id: orgId,
    });

    if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
      masterFeatures = (rpcData as { feature_key: string; is_enabled: boolean }[])
        .filter((r) => r.is_enabled)
        .map((r) => r.feature_key);
      featuresLoaded = true;
    } else {
      // Fallback before Phase 0 SQL migration is applied
      const { data: toggleRows } = await supabase
        .from("org_feature_toggles")
        .select("is_enabled, features(key)")
        .eq("org_id", orgId);

      if (Array.isArray(toggleRows) && toggleRows.length > 0) {
        masterFeatures = (toggleRows as any[])
          .filter((r) => r.is_enabled && r.features?.key)
          .map((r) => r.features.key as string);
        featuresLoaded = true;
      }
    }
  }

  // Load campus-level disabled_modules (+ Phase 2 institution config when the
  // tenant has migration 0003) from the safe public projection.
  let config: InstitutionConfig | undefined;
  try {
    const full = await tenantClient
      .from("org_settings_public")
      .select(`disabled_modules, ${PHASE2_CONFIG_COLUMNS}`)
      .limit(1).maybeSingle();
    let row: any = full.data;
    if (full.error) {
      // Pre-Phase-2 tenant: config columns don't exist yet.
      const legacy = await tenantClient.from("org_settings_public").select("disabled_modules").limit(1).maybeSingle();
      row = legacy.data;
    } else if (row) {
      config = toInstitutionConfig(row);
    }
    if (Array.isArray(row?.disabled_modules)) {
      disabledModules = row.disabled_modules as string[];
    }
  } catch {
    // Safe ignore prior to schema migration
  }

  const disabledSet = new Set(disabledModules);
  const features = masterFeatures.filter((k) => !disabledSet.has(k));

  return { masterFeatures, disabledModules, features, featuresLoaded, config };
}

// org_public with the 0013 access columns; falls back to the pre-0013 shape.
const ORG_PUBLIC_BASE = "id, name, slug, logo_url, supabase_url, supabase_anon_key, status";
async function selectOrgPublic(slug: string) {
  const full = await supabase.from("org_public")
    .select(`${ORG_PUBLIC_BASE}, portal_access, plan_max_students, plan_max_staff`)
    .eq("slug", slug).maybeSingle();
  if (!full.error) return full;
  return supabase.from("org_public").select(ORG_PUBLIC_BASE).eq("slug", slug).maybeSingle();
}

const PHASE2_CONFIG_COLUMNS =
  "institution_category, enabled_stages, country_code, currency_code, currency_minor_units, " +
  "locale, timezone, default_language, date_format, terminology_overrides";

function toInstitutionConfig(row: any): InstitutionConfig {
  return {
    institutionCategory:  row.institution_category ?? null,
    enabledStages:        Array.isArray(row.enabled_stages) ? row.enabled_stages : [],
    countryCode:          row.country_code ?? null,
    currencyCode:         row.currency_code ?? null,
    currencyMinorUnits:   typeof row.currency_minor_units === "number" ? row.currency_minor_units : null,
    locale:               row.locale ?? null,
    timezone:             row.timezone ?? null,
    defaultLanguage:      row.default_language ?? null,
    dateFormat:           row.date_format ?? null,
    terminologyOverrides: row.terminology_overrides && typeof row.terminology_overrides === "object"
      ? row.terminology_overrides : {},
  };
}

function registerLocale(config: InstitutionConfig | undefined) {
  setActiveLocaleConfig(config ? {
    currencyCode:       config.currencyCode,
    currencyMinorUnits: config.currencyMinorUnits,
    locale:             config.locale,
    timezone:           config.timezone,
    dateFormat:         config.dateFormat,
  } : null);
}

// ── Provider ───────────────────────────────────────────────
export function TenantProvider({ children }: { children: ReactNode }) {
  const [tenant,   setTenant]   = useState<TenantInfo | null>(null);
  const [slug,     setSlug]     = useState<string | null>(null);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState<string | null>(null);
  const [tenantDb, setTenantDb] = useState<SupabaseClient | null>(null);

  const applyEntitlements = useCallback(async (orgId: string | undefined, client: SupabaseClient) => {
    const ent = await fetchEntitlements(orgId, client);
    if (ent.config) registerLocale(ent.config);
    setTenant((prev) => prev ? {
      ...prev,
      id:              orgId ?? prev.id,
      features:        ent.features,
      masterFeatures:  ent.masterFeatures,
      disabledModules: ent.disabledModules,
      featuresLoaded:  ent.featuresLoaded,
      config:          ent.config ?? prev.config,
    } : prev);
  }, []);

  const refreshFeatures = useCallback(async () => {
    if (!tenantDb || !tenant?.id) return;
    await applyEntitlements(tenant.id, tenantDb);
  }, [tenantDb, tenant?.id, applyEntitlements]);

  // ── Set tenant directly from org object ───────────────
  const setTenantFromOrg = useCallback(async (org: Organization) => {
    if (!org.supabase_url || !org.supabase_anon_key) {
      setError(`School portal not fully configured. Contact your admin.`);
      return;
    }

    if (org.status === "locked") {
      setError(`The portal for "${org.name}" has been temporarily locked.`);
      return;
    }
    if (org.status === "suspended") {
      setError(`The portal for "${org.name}" has been suspended.`);
      return;
    }
    if (org.status !== "approved") {
      setError(`"${org.name}" is not yet approved on GMIS.`);
      return;
    }

    const client = getTenantClient(org.supabase_url, org.supabase_anon_key, org.slug);
    setTenantDb(client);

    const cachedAny = org as any;
    const preloadedFeatures = Array.isArray(cachedAny.features) ? cachedAny.features : [];
    const preloadedMaster   = Array.isArray(cachedAny.masterFeatures) ? cachedAny.masterFeatures : preloadedFeatures;
    const preloadedDisabled = Array.isArray(cachedAny.disabledModules) ? cachedAny.disabledModules : [];
    const preloadedConfig   = cachedAny.config as InstitutionConfig | undefined;
    registerLocale(preloadedConfig);

    setTenant({
      id:                org.id,
      slug:              org.slug,
      name:              org.name,
      logo_url:          org.logo_url ?? undefined,
      supabase_url:      org.supabase_url,
      supabase_anon_key: org.supabase_anon_key,
      status:            org.status,
      features:          preloadedFeatures,
      masterFeatures:    preloadedMaster,
      disabledModules:   preloadedDisabled,
      featuresLoaded:    Boolean(cachedAny.featuresLoaded),
      config:            preloadedConfig,
      portalAccess:      org.portal_access === "restricted" ? "restricted" : "open",
      planLimits:        { maxStudents: org.plan_max_students ?? null, maxStaff: org.plan_max_staff ?? null },
    });
    setSlug(org.slug);
    setError(null);

    if (Platform.OS !== "web") {
      try { await AsyncStorage.setItem(STORED_SLUG_KEY, org.slug); } catch {}
    }

    // Always sync live Master + Campus feature entitlements
    applyEntitlements(org.id, client).catch(() => {});
  }, [applyEntitlements]);

  // ── Set tenant by slug (queries DB) ───────────────────
  const loadTenant = useCallback(async (s: string) => {
    setLoading(true);
    setError(null);
    const cleanSlug = s.toLowerCase().trim();

    // Fast path: cached org + entitlements
    try {
      const raw = await AsyncStorage.getItem(STORED_ORG_KEY(cleanSlug));
      if (raw) {
        const cached = JSON.parse(raw) as Organization & { _ts: number };
        if (cached._ts && Date.now() - cached._ts < ORG_CACHE_TTL) {
          await setTenantFromOrg(cached);
          setLoading(false);
          selectOrgPublic(cleanSlug)
            .then(async ({ data: fresh }) => {
              if (fresh) {
                const c = getTenantClient((fresh as any).supabase_url, (fresh as any).supabase_anon_key, cleanSlug);
                const ent = await fetchEntitlements((fresh as any).id, c);
                const merged = { ...fresh, ...ent, _ts: Date.now() };
                AsyncStorage.setItem(STORED_ORG_KEY(cleanSlug), JSON.stringify(merged)).catch(() => {});
              }
            });
          return;
        }
      }
    } catch {}

    // Slow path: DB query via org_public + entitlements
    try {
      const { data: org, error: orgError } = await selectOrgPublic(cleanSlug);

      if (orgError) {
        console.error("TenantContext loadTenant error:", orgError);
        setError(`Could not load school info. Check your connection.`);
        setLoading(false);
        return;
      }

      if (!org) {
        setError(`School "${s}" is not registered on GMIS.`);
        setLoading(false);
        return;
      }

      const client = getTenantClient((org as any).supabase_url, (org as any).supabase_anon_key, cleanSlug);
      const ent = await fetchEntitlements((org as any).id, client);
      const enriched = { ...org, ...ent };

      await setTenantFromOrg(enriched as Organization);
      AsyncStorage.setItem(STORED_ORG_KEY(cleanSlug), JSON.stringify({ ...enriched, _ts: Date.now() })).catch(() => {});
    } catch (err) {
      console.error("TenantContext exception:", err);
      setError("Failed to load school information. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [setTenantFromOrg]);

  // ── Init ───────────────────────────────────────────────
  useEffect(() => {
    async function init() {
      if (Platform.OS === "web") {
        const subdomain = getTenantSlug();
        if (subdomain) {
          await loadTenant(subdomain);
          return;
        }
        setLoading(false);
        return;
      }

      try {
        const stored = await AsyncStorage.getItem(STORED_SLUG_KEY);
        if (stored) {
          await loadTenant(stored);
          return;
        }
      } catch {}

      setLoading(false);
    }

    init();
  }, [loadTenant]);

  const setTenantSlug = useCallback(
    async (s: string) => { await loadTenant(s); },
    [loadTenant]
  );

  const clearTenant = useCallback(() => {
    registerLocale(undefined);
    setTenant(null);
    setTenantDb(null);
    setSlug(null);
    setError(null);
    try { AsyncStorage.removeItem(STORED_SLUG_KEY); } catch {}
  }, []);

  const isMainPlatform = !slug && !loading;

  return (
    <TenantContext.Provider value={{
      tenant, slug, loading, error,
      isMainPlatform,
      tenantDb,
      tenantClient: tenantDb,
      setTenantSlug,
      setTenantFromOrg,
      refreshFeatures,
      clearTenant,
    }}>
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error("useTenant must be used inside <TenantProvider>");
  return ctx;
}
