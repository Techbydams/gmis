// ============================================================
// GMIS — Global Institution Onboarding & Registration
// Route: /register  (public portal application intake)
//
// 4-step workflow:
//   1. Institution & Scope (name, slug, category, multi-stage levels, template, hosting)
//   2. Localization & Admin Contact (country, currency, timezone, language — NO discarded password)
//   3. Regulatory Documents (dynamic from selected category, uploaded to org-documents)
//   4. Review & Submit (via submit_institution_application() SECURITY DEFINER RPC)
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useMemo, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { generateUuidV4, isValidEmail } from "@/lib/helpers";
import {
  Badge,
  Button,
  Card,
  Icon,
  Input,
  SelectModal,
  Spinner,
  Text,
} from "@/components/ui";
import { useTheme } from "@/context/ThemeContext";
import { brand, fontSize, fontWeight, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { AuthShell } from "@/components/auth/AuthShell";
import {
  COUNTRY_PRESETS,
  FALLBACK_CATEGORIES,
  LANGUAGE_OPTIONS,
  STAGE_CATALOG,
  STAGE_LABEL_MAP,
} from "@/lib/phase1/catalog";
import {
  checkSlugAvailableRpc,
  fetchOnboardingCatalog,
  submitInstitutionApplicationRpc,
  notifyNewApplication,
} from "@/lib/phase1/api";
import type {
  AcademicStructureTemplate,
  HostingMode,
  InstitutionCategory,
  RequiredDocType,
} from "@/lib/phase1/types";

function nameToSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 40);
}

function isValidSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/.test(slug);
}

const STEPS = [
  "Institution",
  "Location & contact",
  "Documents",
  "Review",
] as const;

interface DocFile {
  name: string;
  size: number;
  mimeType: string;
  uri?: string;
  webFile?: File;
}

interface RegisterFormState {
  name: string;
  proposed_slug: string;
  category_id: string;
  category_key: string;
  selected_stages: string[];
  template_id: string;
  hosting_mode: HostingMode;
  country_code: string;
  country: string;
  region_state: string;
  currency_code: string;
  currency_minor_units: number;
  locale: string;
  timezone: string;
  default_language: string;
  date_format: string;
  address: string;
  phone: string;
  website: string;
  admin_name: string;
  admin_email: string;
  admin_phone: string;
  byo_supabase_url: string;
  byo_supabase_anon_key: string;
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.reviewRow, { borderBottomColor: colors.border.subtle }]}>
      <Text variant="caption" color="muted" style={{ width: 150, flexShrink: 0 }}>
        {label}
      </Text>
      <Text variant="label" color="primary" weight="semibold" style={{ flex: 1 }}>
        {value || "—"}
      </Text>
    </View>
  );
}

function DocUploadBox({
  docSpec,
  file,
  error,
  onSelect,
}: {
  docSpec: RequiredDocType;
  file: DocFile | null;
  error?: string;
  onSelect: (f: DocFile) => void;
}) {
  const { colors } = useTheme();

  const pickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      if ((asset.size ?? 0) > 5 * 1024 * 1024) {
        return;
      }
      onSelect({
        name: asset.name,
        size: asset.size ?? 0,
        mimeType: asset.mimeType || "application/pdf",
        uri: asset.uri,
        webFile: (asset as unknown as { file?: File }).file,
      });
    } catch {
      // Picker canceled or unavailable
    }
  };

  const sizeLabel = file
    ? file.size > 1024 * 1024
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(file.size / 1024))} KB`
    : "";

  return (
    <View style={{ gap: spacing[1] }}>
      <Text variant="label" color="secondary" weight="semibold">
        {docSpec.label}
        {docSpec.required ? " *" : " (Optional)"}
      </Text>
      <TouchableOpacity
        onPress={pickFile}
        activeOpacity={0.8}
        style={[
          styles.docBox,
          {
            borderColor: file
              ? brand.blue
              : error
              ? colors.status.error
              : colors.border.DEFAULT,
            backgroundColor: file ? brand.blueAlpha10 : colors.bg.card,
            borderStyle: file ? "solid" : "dashed",
          },
        ]}
      >
        <Icon
          name={file ? "content-file" : "action-upload"}
          size="lg"
          color={file ? brand.blue : colors.text.muted}
        />
        <View style={{ flex: 1, marginLeft: spacing[3] }}>
          <Text
            variant="body"
            weight={file ? "semibold" : "normal"}
            color={file ? "brand" : "secondary"}
            numberOfLines={1}
          >
            {file ? file.name : "Choose a PDF, JPG or PNG"}
          </Text>
          <Text variant="caption" color="muted">
            {file ? sizeLabel : "Up to 5 MB"}
          </Text>
        </View>
        {file && <Icon name="status-success" size="sm" color={colors.status.success} filled />}
      </TouchableOpacity>
      {error ? (
        <Text variant="caption" color="error">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export default function RegisterPage() {
  const router = useRouter();
  const { colors, isDark } = useTheme();

  const [catalogLoading, setCatalogLoading] = useState(true);
  const [categories, setCategories] = useState<InstitutionCategory[]>(FALLBACK_CATEGORIES);
  const [templates, setTemplates] = useState<AcademicStructureTemplate[]>([]);

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<{
    applicationId: string;
    slug: string;
  } | null>(null);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [slugAvail, setSlugAvail] = useState<boolean | null>(null);
  const [checkingSlug, setCheckingSlug] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [docsByKey, setDocsByKey] = useState<Record<string, DocFile | null>>({});
  const [showAllStages, setShowAllStages] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [editLocale, setEditLocale] = useState(false);

  const [form, setForm] = useState<RegisterFormState>({
    name: "",
    proposed_slug: "",
    category_id: "",
    category_key: "combined_k12",
    selected_stages: ["nursery", "primary", "junior_secondary", "senior_secondary"],
    template_id: "",
    hosting_mode: "managed_create",
    country_code: "NG",
    country: "Nigeria",
    region_state: "",
    currency_code: "NGN",
    currency_minor_units: 2,
    locale: "en-NG",
    timezone: "Africa/Lagos",
    default_language: "en",
    date_format: "DD/MM/YYYY",
    address: "",
    phone: "",
    website: "",
    admin_name: "",
    admin_email: "",
    admin_phone: "",
    byo_supabase_url: "",
    byo_supabase_anon_key: "",
  });

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetchOnboardingCatalog();
        setCategories(res.categories);
        setTemplates(res.templates);

        const defaultCat = res.categories[0];
        if (defaultCat) {
          setForm((prev) => ({
            ...prev,
            category_id: defaultCat.id.startsWith("fallback-") ? "" : defaultCat.id,
            category_key: defaultCat.key,
            selected_stages:
              defaultCat.default_stages.length > 0
                ? [...defaultCat.default_stages]
                : prev.selected_stages,
            template_id: defaultCat.default_template_id ?? "",
          }));
        }
      } finally {
        setCatalogLoading(false);
      }
    })();
  }, []);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.key === form.category_key) ?? categories[0],
    [categories, form.category_key],
  );

  const requiredDocs: RequiredDocType[] = useMemo(() => {
    const raw = selectedCategory?.required_doc_types;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    return [
      { key: "registration_cert", label: "Registration Certificate", required: true },
      { key: "letterhead", label: "Official Letterhead", required: true },
    ];
  }, [selectedCategory]);

  const activeStageChoices = useMemo(() => {
    if (!selectedCategory) return STAGE_CATALOG;
    if (selectedCategory.supports_multi_stage) {
      return STAGE_CATALOG;
    }
    const preferred = new Set(selectedCategory.default_stages);
    const matching = STAGE_CATALOG.filter((s) => preferred.has(s.key));
    return matching.length > 0 ? matching : STAGE_CATALOG;
  }, [selectedCategory]);

  const showToast = (msg: string, ok = false) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 4500);
  };

  const setField = <K extends keyof RegisterFormState>(key: K, value: RegisterFormState[K]) => {
    setErrors((prev) => ({ ...prev, [key]: "" }));
    if (key === "name" && typeof value === "string") {
      setForm((prev) => ({
        ...prev,
        name: value,
        proposed_slug: nameToSlug(value),
      }));
      setSlugAvail(null);
      return;
    }
    if (key === "proposed_slug" && typeof value === "string") {
      setSlugAvail(null);
      setForm((prev) => ({ ...prev, proposed_slug: value.toLowerCase().trim() }));
      return;
    }
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleCategoryChange = (categoryKey: string) => {
    const cat = categories.find((c) => c.key === categoryKey);
    if (!cat) return;
    setErrors((prev) => ({ ...prev, category_key: "", selected_stages: "" }));
    setForm((prev) => ({
      ...prev,
      category_id: cat.id.startsWith("fallback-") ? "" : cat.id,
      category_key: cat.key,
      selected_stages: [...cat.default_stages],
      template_id: cat.default_template_id ?? prev.template_id,
    }));
  };

  const applyTemplatePreset = (templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    setForm((prev) => ({
      ...prev,
      template_id: templateId,
      ...(tpl
        ? {
            country_code: tpl.country_code,
            currency_code: tpl.default_currency,
            currency_minor_units: tpl.currency_minor_units,
            locale: tpl.default_locale,
            timezone: tpl.default_timezone,
            default_language: tpl.default_language,
            date_format: tpl.date_format,
          }
        : {}),
    }));
  };

  const applyCountryPreset = (countryCode: string) => {
    const preset = COUNTRY_PRESETS.find((c) => c.code === countryCode);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      country_code: preset.code,
      country: preset.name,
      currency_code: preset.currencyCode,
      currency_minor_units: preset.currencyMinorUnits,
      locale: preset.locale,
      timezone: preset.timezone,
      default_language: preset.language,
      date_format: preset.dateFormat,
    }));
  };

  const toggleStage = (stageKey: string) => {
    setErrors((prev) => ({ ...prev, selected_stages: "" }));
    setForm((prev) => {
      if (!selectedCategory?.supports_multi_stage) {
        return { ...prev, selected_stages: [stageKey] };
      }
      const exists = prev.selected_stages.includes(stageKey);
      if (exists) {
        if (prev.selected_stages.length === 1) return prev; // keep at least 1
        return {
          ...prev,
          selected_stages: prev.selected_stages.filter((k) => k !== stageKey),
        };
      }
      return { ...prev, selected_stages: [...prev.selected_stages, stageKey] };
    });
  };

  const checkSlug = async () => {
    if (!form.proposed_slug || !isValidSlug(form.proposed_slug)) return;
    setCheckingSlug(true);
    try {
      const ok = await checkSlugAvailableRpc(form.proposed_slug);
      setSlugAvail(ok);
    } finally {
      setCheckingSlug(false);
    }
  };

  const validateStep = (targetStep: number): boolean => {
    const e: Record<string, string> = {};
    if (targetStep === 1) {
      if (!form.name.trim()) e.name = "Institution name is required";
      if (!form.proposed_slug.trim()) e.proposed_slug = "Portal slug is required";
      else if (!isValidSlug(form.proposed_slug)) {
        e.proposed_slug = "Use 3–48 lowercase letters, numbers, or hyphens";
      } else if (slugAvail === false) {
        e.proposed_slug = "This portal URL is already reserved";
      }
      if (!form.category_key) e.category_key = "Select an institution category";
      if (form.selected_stages.length === 0) {
        e.selected_stages = "Select at least one educational stage";
      }
      if (form.hosting_mode === "byo_verified") {
        if (!form.byo_supabase_url.trim().startsWith("https://")) {
          e.byo_supabase_url = "Enter a valid https:// server address";
        }
        if (!form.byo_supabase_anon_key.trim()) {
          e.byo_supabase_anon_key = "Public API key is required";
        }
      }
    }

    if (targetStep === 2) {
      if (!form.country.trim()) e.country = "Country is required";
      if (!form.currency_code.trim()) e.currency_code = "Currency code is required";
      if (!form.timezone.trim()) e.timezone = "Timezone is required";
      if (!form.address.trim()) e.address = "Campus address is required";
      if (!form.phone.trim()) e.phone = "Institution phone is required";
      if (!form.admin_name.trim()) e.admin_name = "Administrator name is required";
      if (!form.admin_email.trim()) e.admin_email = "Administrator email is required";
      else if (!isValidEmail(form.admin_email)) e.admin_email = "Enter a valid email address";
    }

    if (targetStep === 3) {
      for (const spec of requiredDocs) {
        if (spec.required && !docsByKey[spec.key]) {
          e[`doc_${spec.key}`] = `${spec.label} is required`;
        }
      }
    }

    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const uploadSingleDoc = async (
    doc: DocFile,
    storagePath: string,
  ): Promise<string> => {
    let body: File | ArrayBuffer;
    if (doc.webFile) {
      body = doc.webFile;
    } else if (doc.uri) {
      body = await fetch(doc.uri).then((r) => r.arrayBuffer());
    } else {
      throw new Error(`No file data found for ${doc.name}`);
    }

    const { data, error } = await supabase.storage
      .from("org-documents")
      .upload(storagePath, body, { upsert: false, contentType: doc.mimeType || "application/pdf" });
    if (error) throw new Error(`Upload failed (${doc.name}): ${error.message}`);

    const { data: pub } = supabase.storage.from("org-documents").getPublicUrl(data.path);
    return pub.publicUrl;
  };

  const handleSubmit = async () => {
    if (!validateStep(3)) {
      setStep(3);
      return;
    }

    setSubmitting(true);
    try {
      const nonce = generateUuidV4().slice(0, 8);
      const folder = `${form.proposed_slug}-${nonce}`;

      const uploadedDocs: Array<{
        document_type: string;
        file_url: string;
        file_name: string;
      }> = [];

      for (const spec of requiredDocs) {
        const file = docsByKey[spec.key];
        if (!file) continue;
        const ext = file.name.split(".").pop()?.toLowerCase() || "pdf";
        const url = await uploadSingleDoc(file, `${folder}/${spec.key}.${ext}`);
        uploadedDocs.push({
          document_type: spec.key,
          file_url: url,
          file_name: file.name,
        });
      }

      const result = await submitInstitutionApplicationRpc({
        name: form.name.trim(),
        proposed_slug: form.proposed_slug.trim().toLowerCase(),
        category_id: form.category_id || undefined,
        category_key: form.category_key,
        selected_stages: form.selected_stages,
        template_id: form.template_id || null,
        hosting_mode: form.hosting_mode,
        country_code: form.country_code,
        country: form.country.trim(),
        region_state: form.region_state.trim() || undefined,
        currency_code: form.currency_code.trim().toUpperCase(),
        currency_minor_units: form.currency_minor_units,
        locale: form.locale.trim(),
        timezone: form.timezone.trim(),
        default_language: form.default_language,
        date_format: form.date_format,
        address: form.address.trim(),
        phone: form.phone.trim(),
        website: form.website.trim() || undefined,
        admin_name: form.admin_name.trim(),
        admin_email: form.admin_email.trim().toLowerCase(),
        admin_phone: form.admin_phone.trim() || undefined,
        byo_supabase_url:
          form.hosting_mode === "byo_verified" ? form.byo_supabase_url.trim() : undefined,
        byo_supabase_anon_key:
          form.hosting_mode === "byo_verified" ? form.byo_supabase_anon_key.trim() : undefined,
        documents: uploadedDocs,
      });

      // Alert the GMIS platform owners by e-mail. Never blocks or fails the submission.
      notifyNewApplication(result.application_id);

      setSubmittedRef({
        applicationId: result.application_id,
        slug: result.proposed_slug,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      showToast(msg.startsWith("rate_limited") ? "Too many attempts. Please wait a while and try again." : msg || "Failed to submit application", false);
    } finally {
      setSubmitting(false);
    }
  };

  // Stage chips: the category's usual stages first; the rest on request.
  const usualStages = new Set([...(selectedCategory?.default_stages ?? []), ...form.selected_stages]);
  const visibleStages =
    showAllStages || usualStages.size === 0
      ? activeStageChoices
      : activeStageChoices.filter((s) => usualStages.has(s.key));
  const hiddenStageCount = activeStageChoices.length - visibleStages.length;
  const langLabel = LANGUAGE_OPTIONS.find((l) => l.key === form.default_language)?.label ?? form.default_language;

  const STEP_COPY: Record<number, { title: string; subtitle: string }> = {
    1: { title: "Apply for your portal", subtitle: "Tell us about your institution. It takes about five minutes." },
    2: { title: "Location and contact", subtitle: "Where you are, and who will run the portal." },
    3: { title: "Verification documents", subtitle: "We check these before your portal goes live." },
    4: { title: "Review and submit", subtitle: "Check the details below, then send your application." },
  };

  if (catalogLoading) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary }]}>
        <Spinner size="lg" label="Loading..." />
      </View>
    );
  }

  if (submittedRef) {
    return (
      <AuthShell
        platform
        width={480}
        title="Application received"
        subtitle={`We'll review ${form.name} and email ${form.admin_email} with a link to finish setting up your portal.`}
        tagline="Thank you. We'll be in touch soon."
      >
        <View style={[styles.refCard, { backgroundColor: colors.bg.secondary, borderColor: colors.border.DEFAULT }]}>
          <ReviewRow label="Reference" value={submittedRef.applicationId} />
          <ReviewRow label="Portal address" value={`${submittedRef.slug}.gmis.app`} />
          <ReviewRow label="Status" value="Awaiting review" />
        </View>
        <Button label="Back to GMIS home" variant="primary" size="lg" full onPress={() => router.replace("/(landing)")} style={{ marginTop: spacing[6] }} />
      </AuthShell>
    );
  }

  const copy = STEP_COPY[step];

  return (
    <AuthShell
      platform
      width={480}
      title={copy.title}
      subtitle={copy.subtitle}
      scrollKey={step}
      tagline="One portal for your whole institution: records, results, fees and parents."
      footer={
        <Text variant="caption" color="muted" align="center">
          Questions first?{" "}
          <Text variant="caption" color="link" weight="semibold" onPress={() => router.push("/contact" as any)}>Talk to us</Text>
        </Text>
      }
    >
      {toast && (
        <View
          style={[
            styles.toast,
            {
              backgroundColor: toast.ok ? colors.status.successBg : colors.status.errorBg,
              borderColor: toast.ok ? colors.status.successBorder : colors.status.errorBorder,
            },
          ]}
        >
          <Icon
            name={toast.ok ? "status-success" : "status-error"}
            size="sm"
            color={toast.ok ? colors.status.success : colors.status.error}
          />
          <Text variant="caption" color={toast.ok ? "success" : "error"} style={{ flex: 1 }}>
            {toast.msg}
          </Text>
        </View>
      )}

      {/* Progress */}
      <View style={{ marginBottom: spacing[6] }}>
        <View style={[layout.row, { gap: spacing[2] }]}>
          {STEPS.map((label, idx) => (
            <View key={label} style={[styles.stepBar, { backgroundColor: idx < step ? brand.blue : colors.border.DEFAULT }]} />
          ))}
        </View>
        <Text variant="caption" color="muted" style={{ marginTop: spacing[2] }}>
          Step {step} of {STEPS.length} · {STEPS[step - 1]}
        </Text>
      </View>

      {/* ── STEP 1: INSTITUTION ── */}
      {step === 1 && (
        <>
          <Input
            label="Institution name"
            placeholder="e.g. St. Jude Academy"
            value={form.name}
            onChangeText={(v) => setField("name", v)}
            error={errors.name}
          />

          <Input
            label="Portal address"
            placeholder="stjude-academy"
            value={form.proposed_slug}
            onChangeText={(v) => setField("proposed_slug", v)}
            onBlur={checkSlug}
            autoCapitalize="none"
            error={errors.proposed_slug}
            hint={
              checkingSlug
                ? "Checking availability..."
                : slugAvail === true
                ? `${form.proposed_slug}.gmis.app is available`
                : slugAvail === false
                ? `${form.proposed_slug}.gmis.app is taken`
                : `${form.proposed_slug || "yourschool"}.gmis.app`
            }
          />

          <SelectModal
            label="Type of institution"
            value={form.category_key}
            options={categories.map((c) => ({ label: c.label, value: c.key }))}
            onChange={handleCategoryChange}
            error={errors.category_key}
          />

          {selectedCategory?.supports_multi_stage && (
            <View style={{ gap: spacing[2], marginBottom: spacing[4] }}>
              <Text variant="caption" color="secondary" weight="medium">
                Levels you teach
              </Text>
              <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
                {visibleStages.map((st) => {
                  const active = form.selected_stages.includes(st.key);
                  return (
                    <TouchableOpacity
                      key={st.key}
                      onPress={() => toggleStage(st.key)}
                      activeOpacity={0.75}
                      style={[
                        styles.stageChip,
                        {
                          backgroundColor: active ? brand.blueAlpha10 : colors.bg.secondary,
                          borderColor: active ? brand.blue : colors.border.DEFAULT,
                        },
                      ]}
                    >
                      <Text variant="caption" weight={active ? "semibold" : "normal"} color={active ? "brand" : "secondary"}>
                        {st.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {hiddenStageCount > 0 && (
                <Text variant="caption" color="link" onPress={() => setShowAllStages(true)}>
                  Show {hiddenStageCount} more levels
                </Text>
              )}
              {errors.selected_stages ? (
                <Text variant="caption" color="error">{errors.selected_stages}</Text>
              ) : null}
            </View>
          )}

          <Text
            variant="caption"
            color="link"
            weight="medium"
            onPress={() => setShowAdvanced((v) => !v)}
            style={{ marginBottom: spacing[4] }}
          >
            {showAdvanced ? "Hide advanced options" : "Advanced options"}
          </Text>

          {showAdvanced && (
            <View style={{ marginBottom: spacing[2] }}>
              {templates.length > 0 && (
                <SelectModal
                  label="Curriculum template"
                  placeholder="Pick a starting structure"
                  value={form.template_id}
                  options={templates.map((t) => ({ label: t.name, value: t.id }))}
                  onChange={applyTemplatePreset}
                />
              )}
              <SelectModal
                label="Hosting"
                value={form.hosting_mode}
                options={[
                  { label: "Hosted by GMIS (recommended)", value: "managed_create" },
                  { label: "Self-hosted (your own server)", value: "byo_verified" },
                ]}
                onChange={(v) => setField("hosting_mode", v as HostingMode)}
              />
              {form.hosting_mode === "byo_verified" && (
                <>
                  <Input
                    label="Server address"
                    placeholder="https://"
                    value={form.byo_supabase_url}
                    onChangeText={(v) => setField("byo_supabase_url", v)}
                    autoCapitalize="none"
                    error={errors.byo_supabase_url}
                  />
                  <Input
                    label="Public API key"
                    placeholder="eyJ..."
                    value={form.byo_supabase_anon_key}
                    onChangeText={(v) => setField("byo_supabase_anon_key", v)}
                    autoCapitalize="none"
                    error={errors.byo_supabase_anon_key}
                  />
                </>
              )}
            </View>
          )}
        </>
      )}

      {/* ── STEP 2: LOCATION & CONTACT ── */}
      {step === 2 && (
        <>
          <SelectModal
            label="Country"
            value={form.country_code}
            options={COUNTRY_PRESETS.map((c) => ({ label: c.name, value: c.code }))}
            onChange={applyCountryPreset}
          />
          <Text variant="caption" color="muted" style={{ marginTop: -spacing[2], marginBottom: spacing[4] }}>
            {form.currency_code} · {form.timezone} · {langLabel}{"  "}
            <Text variant="caption" color="link" onPress={() => setEditLocale((v) => !v)}>
              {editLocale ? "Done" : "Change"}
            </Text>
          </Text>

          {editLocale && (
            <>
              <View style={[layout.row, { gap: spacing[3] }]}>
                <View style={layout.fill}>
                  <Input
                    label="Currency"
                    value={form.currency_code}
                    onChangeText={(v) => setField("currency_code", v.toUpperCase())}
                    error={errors.currency_code}
                  />
                </View>
                <View style={layout.fill}>
                  <Input
                    label="Time zone"
                    value={form.timezone}
                    onChangeText={(v) => setField("timezone", v)}
                    error={errors.timezone}
                  />
                </View>
              </View>
              <SelectModal
                label="Portal language"
                value={form.default_language}
                options={LANGUAGE_OPTIONS.map((l) => ({ label: l.label, value: l.key }))}
                onChange={(v) => setField("default_language", v)}
              />
            </>
          )}

          <Input
            label="Address"
            placeholder="Street, city"
            value={form.address}
            onChangeText={(v) => setField("address", v)}
            error={errors.address}
          />
          <Input
            label="State or region (optional)"
            placeholder="e.g. Lagos"
            value={form.region_state}
            onChangeText={(v) => setField("region_state", v)}
          />
          <Input
            label="Institution phone"
            placeholder="+234 800 000 0000"
            value={form.phone}
            onChangeText={(v) => setField("phone", v)}
            keyboardType="phone-pad"
            error={errors.phone}
          />

          <View style={[styles.divider, { backgroundColor: colors.border.DEFAULT }]} />

          <Input
            label="Administrator's name"
            placeholder="e.g. Dr. Adewale Martins"
            value={form.admin_name}
            onChangeText={(v) => setField("admin_name", v)}
            error={errors.admin_name}
          />
          <Input
            label="Administrator's email"
            placeholder="principal@yourschool.edu"
            value={form.admin_email}
            onChangeText={(v) => setField("admin_email", v)}
            autoCapitalize="none"
            keyboardType="email-address"
            error={errors.admin_email}
            hint="We'll email a link here to set the password."
          />
        </>
      )}

      {/* ── STEP 3: DOCUMENTS ── */}
      {step === 3 && (
        <View style={{ gap: spacing[4], marginBottom: spacing[4] }}>
          {requiredDocs.map((spec) => (
            <DocUploadBox
              key={spec.key}
              docSpec={spec}
              file={docsByKey[spec.key] ?? null}
              error={errors[`doc_${spec.key}`]}
              onSelect={(file) => {
                setErrors((prev) => ({ ...prev, [`doc_${spec.key}`]: "" }));
                setDocsByKey((prev) => ({ ...prev, [spec.key]: file }));
              }}
            />
          ))}
        </View>
      )}

      {/* ── STEP 4: REVIEW ── */}
      {step === 4 && (
        <View style={{ marginBottom: spacing[4] }}>
          <ReviewRow label="Institution" value={form.name} />
          <ReviewRow label="Portal address" value={`${form.proposed_slug}.gmis.app`} />
          <ReviewRow label="Type" value={selectedCategory?.label ?? form.category_key} />
          <ReviewRow label="Levels" value={form.selected_stages.map((s) => STAGE_LABEL_MAP[s] ?? s).join(", ")} />
          <ReviewRow label="Country" value={`${form.country} · ${form.currency_code}`} />
          <ReviewRow label="Administrator" value={`${form.admin_name} · ${form.admin_email}`} />
          <ReviewRow
            label="Documents"
            value={Object.values(docsByKey).filter(Boolean).map((d) => d!.name).join(", ") || "None"}
          />
        </View>
      )}

      {/* Controls */}
      <View style={[layout.row, { gap: spacing[3], marginTop: spacing[2] }]}>
        {step > 1 && (
          <Button label="Back" variant="ghost" size="lg" onPress={() => setStep((s) => Math.max(1, s - 1))} />
        )}
        {step < STEPS.length ? (
          <Button
            label="Continue"
            variant="primary"
            size="lg"
            full
            style={layout.fill}
            onPress={() => {
              if (validateStep(step)) setStep((s) => s + 1);
            }}
          />
        ) : (
          <Button
            label={submitting ? "Submitting..." : "Submit application"}
            variant="primary"
            size="lg"
            full
            style={layout.fill}
            loading={submitting}
            onPress={handleSubmit}
          />
        )}
      </View>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    top: spacing[4],
    right: spacing[4],
    left: spacing[4],
    zIndex: 99,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
  },
  logoMark: {
    width: spacing[7],
    height: spacing[7],
    borderRadius: radius.md,
    backgroundColor: brand.blue,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollBody: {
    padding: spacing[4],
    paddingBottom: spacing[12],
    alignItems: "center",
  },
  container: {
    width: "100%",
    maxWidth: 720,
  },
  stepPill: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1] + 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  stageChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
  },
  modeCard: {
    flex: 1,
    minWidth: 200,
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing[1],
  },
  docBox: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing[4],
    borderRadius: radius.md,
    borderWidth: 1,
  },
  reviewRow: {
    flexDirection: "row",
    paddingVertical: spacing[2] + 2,
    borderBottomWidth: 1,
    gap: spacing[3],
  },
  doneCircle: {
    width: spacing[14],
    height: spacing[14],
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepBar: { flex: 1, height: 4, borderRadius: radius.full },
  divider: { height: 1, marginVertical: spacing[4] },
  refCard: {
    width: "100%",
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
