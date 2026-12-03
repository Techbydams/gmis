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
  "Institution & Scope",
  "Localization & Admin",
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
            {file ? file.name : "Tap to select PDF, JPG, or PNG"}
          </Text>
          <Text variant="caption" color="muted">
            {file ? sizeLabel : "Max 5 MB · Stored in org-documents"}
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
          e.byo_supabase_url = "Valid https:// Supabase URL is required";
        }
        if (!form.byo_supabase_anon_key.trim()) {
          e.byo_supabase_anon_key = "Supabase anon key is required";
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

      setSubmittedRef({
        applicationId: result.application_id,
        slug: result.proposed_slug,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to submit application", false);
    } finally {
      setSubmitting(false);
    }
  };

  if (catalogLoading) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary }]}>
        <Spinner size="lg" label="Loading global institution catalog..." />
      </View>
    );
  }

  if (submittedRef) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary, padding: spacing[6] }]}>
        <Card padding="lg" style={{ maxWidth: 520, width: "100%", alignItems: "center", gap: spacing[4] }}>
          <View style={[styles.doneCircle, { backgroundColor: colors.status.successBg, borderColor: colors.status.successBorder }]}>
            <Icon name="status-success" size="2xl" color={colors.status.success} filled />
          </View>
          <Text variant="heading" color="primary" align="center">
            Application Submitted
          </Text>
          <Text variant="body" color="secondary" align="center">
            {form.name} is now queued for verification. Once reviewed and provisioned by DAMS Platform Admin, a secure single-use onboarding link will be sent to {form.admin_email}.
          </Text>
          <View style={[styles.refCard, { backgroundColor: colors.bg.secondary, borderColor: colors.border.DEFAULT }]}>
            <ReviewRow label="Application ID" value={submittedRef.applicationId} />
            <ReviewRow label="Portal URL" value={`${submittedRef.slug}.gmis.app`} />
            <ReviewRow
              label="Selected Stages"
              value={form.selected_stages.map((s) => STAGE_LABEL_MAP[s] ?? s).join(", ")}
            />
            <ReviewRow label="Status" value="Submitted (Awaiting Review)" />
          </View>
          <Button label="Back to GMIS home" full onPress={() => router.replace("/(landing)")} />
        </Card>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[layout.fill, { backgroundColor: colors.bg.primary }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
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

      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border.DEFAULT }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(landing)"))}
          style={[layout.row, { gap: spacing[2] }]}
        >
          <Icon name="ui-back" size="sm" color={colors.text.secondary} />
          <Text variant="label" color="secondary">
            Back
          </Text>
        </TouchableOpacity>
        <View style={[layout.row, { gap: spacing[2] }]}>
          <View style={styles.logoMark}>
            <Text variant="label" color="white" weight="black">
              G
            </Text>
          </View>
          <Text variant="subtitle" color="primary" weight="bold">
            GMIS Global Onboarding
          </Text>
        </View>
        <Text variant="caption" color="muted">
          Step {step}/{STEPS.length}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollBody}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.container}>
          {/* Step indicator */}
          <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap", marginBottom: spacing[4] }]}>
            {STEPS.map((label, idx) => {
              const num = idx + 1;
              const active = step === num;
              const done = step > num;
              return (
                <View
                  key={label}
                  style={[
                    styles.stepPill,
                    {
                      backgroundColor: active
                        ? brand.blueAlpha15
                        : done
                        ? colors.status.successBg
                        : colors.bg.secondary,
                      borderColor: active
                        ? brand.blue
                        : done
                        ? colors.status.successBorder
                        : colors.border.DEFAULT,
                    },
                  ]}
                >
                  <Text
                    variant="caption"
                    weight="semibold"
                    color={active ? "brand" : done ? "success" : "muted"}
                  >
                    {num}. {label}
                  </Text>
                </View>
              );
            })}
          </View>

          <Card padding="lg" style={{ gap: spacing[4] }}>
            {/* ── STEP 1: INSTITUTION & EDUCATIONAL SCOPE ── */}
            {step === 1 && (
              <>
                <View style={{ gap: spacing[1] }}>
                  <Text variant="heading" color="primary">
                    Institution Profile & Levels
                  </Text>
                  <Text variant="caption" color="muted">
                    One school, one portal, one isolated database — even when operating multiple levels such as Nursery, Primary, and Secondary together.
                  </Text>
                </View>

                <Input
                  label="Institution Full Name *"
                  placeholder="e.g. St. Jude Combined Academy"
                  value={form.name}
                  onChangeText={(v) => setField("name", v)}
                  error={errors.name}
                />

                <View style={{ gap: spacing[1] }}>
                  <Input
                    label="Portal Subdomain *"
                    placeholder="e.g. stjude-academy"
                    value={form.proposed_slug}
                    onChangeText={(v) => setField("proposed_slug", v)}
                    onBlur={checkSlug}
                    autoCapitalize="none"
                    error={errors.proposed_slug}
                    hint={`Portal URL: https://${form.proposed_slug || "yourschool"}.gmis.app`}
                  />
                  {checkingSlug ? (
                    <Text variant="caption" color="muted">
                      Checking availability...
                    </Text>
                  ) : slugAvail === true ? (
                    <Text variant="caption" color="success">
                      Subdomain is available.
                    </Text>
                  ) : slugAvail === false ? (
                    <Text variant="caption" color="error">
                      Subdomain is already reserved.
                    </Text>
                  ) : null}
                </View>

                <SelectModal
                  label="Institution Category *"
                  value={form.category_key}
                  options={categories.map((c) => ({ label: c.label, value: c.key }))}
                  onChange={handleCategoryChange}
                  error={errors.category_key}
                />

                {/* Multi-stage selector */}
                <View style={{ gap: spacing[2] }}>
                  <Text variant="label" color="secondary" weight="semibold">
                    Educational Stages Operated *{" "}
                    {selectedCategory?.supports_multi_stage
                      ? "(Select all that apply under this campus)"
                      : "(Single-stage category)"}
                  </Text>
                  <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
                    {activeStageChoices.map((st) => {
                      const active = form.selected_stages.includes(st.key);
                      return (
                        <TouchableOpacity
                          key={st.key}
                          onPress={() => toggleStage(st.key)}
                          activeOpacity={0.75}
                          style={[
                            styles.stageChip,
                            {
                              backgroundColor: active ? brand.blueAlpha15 : colors.bg.secondary,
                              borderColor: active ? brand.blue : colors.border.DEFAULT,
                            },
                          ]}
                        >
                          <Icon
                            name={active ? "status-success" : "ui-add"}
                            size="xs"
                            color={active ? brand.blue : colors.text.muted}
                          />
                          <Text
                            variant="caption"
                            weight={active ? "semibold" : "normal"}
                            color={active ? "brand" : "secondary"}
                          >
                            {st.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {errors.selected_stages ? (
                    <Text variant="caption" color="error">
                      {errors.selected_stages}
                    </Text>
                  ) : null}
                </View>

                {templates.length > 0 && (
                  <SelectModal
                    label="Academic Structure Blueprint (Optional Preset)"
                    placeholder="Choose country / curriculum template"
                    value={form.template_id}
                    options={templates.map((t) => ({
                      label: `${t.name} (${t.country_code} · ${t.default_currency})`,
                      value: t.id,
                    }))}
                    onChange={applyTemplatePreset}
                  />
                )}

                {/* Hosting Mode */}
                <View style={{ gap: spacing[2] }}>
                  <Text variant="label" color="secondary" weight="semibold">
                    Database Hosting Mode
                  </Text>
                  <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
                    {(
                      [
                        {
                          mode: "managed_create" as const,
                          title: "GMIS Managed Cloud",
                          desc: "Automated provisioning & backups",
                        },
                        {
                          mode: "byo_verified" as const,
                          title: "Bring Your Own Supabase",
                          desc: "Enterprise self-owned project",
                        },
                      ]
                    ).map((item) => {
                      const active = form.hosting_mode === item.mode;
                      return (
                        <TouchableOpacity
                          key={item.mode}
                          onPress={() => setField("hosting_mode", item.mode)}
                          activeOpacity={0.8}
                          style={[
                            styles.modeCard,
                            {
                              backgroundColor: active ? brand.blueAlpha10 : colors.bg.secondary,
                              borderColor: active ? brand.blue : colors.border.DEFAULT,
                            },
                          ]}
                        >
                          <Text variant="label" weight="bold" color={active ? "brand" : "primary"}>
                            {item.title}
                          </Text>
                          <Text variant="caption" color="muted">
                            {item.desc}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {form.hosting_mode === "byo_verified" && (
                  <View style={{ gap: spacing[3] }}>
                    <Input
                      label="Your Supabase Project URL *"
                      placeholder="https://yourprojectref.supabase.co"
                      value={form.byo_supabase_url}
                      onChangeText={(v) => setField("byo_supabase_url", v)}
                      autoCapitalize="none"
                      error={errors.byo_supabase_url}
                    />
                    <Input
                      label="Your Supabase Anon Key *"
                      placeholder="eyJ..."
                      value={form.byo_supabase_anon_key}
                      onChangeText={(v) => setField("byo_supabase_anon_key", v)}
                      autoCapitalize="none"
                      error={errors.byo_supabase_anon_key}
                    />
                  </View>
                )}
              </>
            )}

            {/* ── STEP 2: LOCALIZATION & FOUNDING ADMIN ── */}
            {step === 2 && (
              <>
                <View style={{ gap: spacing[1] }}>
                  <Text variant="heading" color="primary">
                    Localization & Administrator Contact
                  </Text>
                  <Text variant="caption" color="muted">
                    Configure currency, timezone, and primary language for your campus. Administrator passwords are set securely after provisioning via an encrypted single-use invite link.
                  </Text>
                </View>

                <SelectModal
                  label="Country Preset *"
                  value={form.country_code}
                  options={COUNTRY_PRESETS.map((c) => ({
                    label: `${c.name} (${c.currencyCode} · ${c.timezone})`,
                    value: c.code,
                  }))}
                  onChange={applyCountryPreset}
                />

                <View style={[layout.row, { gap: spacing[3], flexWrap: "wrap" }]}>
                  <Input
                    label="Country Name *"
                    value={form.country}
                    onChangeText={(v) => setField("country", v)}
                    error={errors.country}
                    containerStyle={layout.fill}
                  />
                  <Input
                    label="State / Region / Department"
                    placeholder="e.g. Lagos, Littoral, Ontario"
                    value={form.region_state}
                    onChangeText={(v) => setField("region_state", v)}
                    containerStyle={layout.fill}
                  />
                </View>

                <View style={[layout.row, { gap: spacing[3], flexWrap: "wrap" }]}>
                  <Input
                    label="Currency Code *"
                    value={form.currency_code}
                    onChangeText={(v) => setField("currency_code", v.toUpperCase())}
                    hint={`${form.currency_minor_units} decimal places (e.g. XOF=0, NGN=2)`}
                    error={errors.currency_code}
                    containerStyle={layout.fill}
                  />
                  <Input
                    label="Timezone (IANA) *"
                    value={form.timezone}
                    onChangeText={(v) => setField("timezone", v)}
                    error={errors.timezone}
                    containerStyle={layout.fill}
                  />
                </View>

                <SelectModal
                  label="Primary Portal Language *"
                  value={form.default_language}
                  options={LANGUAGE_OPTIONS.map((l) => ({ label: l.label, value: l.key }))}
                  onChange={(v) => setField("default_language", v)}
                />

                <Input
                  label="Campus Physical Address *"
                  placeholder="Street, city, postal code"
                  value={form.address}
                  onChangeText={(v) => setField("address", v)}
                  error={errors.address}
                />

                <View style={[layout.row, { gap: spacing[3], flexWrap: "wrap" }]}>
                  <Input
                    label="Institution Phone *"
                    placeholder="+234 800 000 0000"
                    value={form.phone}
                    onChangeText={(v) => setField("phone", v)}
                    error={errors.phone}
                    containerStyle={layout.fill}
                  />
                  <Input
                    label="Website (Optional)"
                    placeholder="https://yourschool.edu"
                    value={form.website}
                    onChangeText={(v) => setField("website", v)}
                    autoCapitalize="none"
                    containerStyle={layout.fill}
                  />
                </View>

                <Card variant="info" padding="sm">
                  <Text variant="caption" color="info">
                    Zero Weak Password Collection: Do not create a password here. After provisioning completes, {form.admin_email || "the founding administrator"} will receive an encrypted onboarding link to activate super-admin access cleanly.
                  </Text>
                </Card>

                <Input
                  label="Founding Administrator Full Name *"
                  placeholder="e.g. Dr. Adewale Martins"
                  value={form.admin_name}
                  onChangeText={(v) => setField("admin_name", v)}
                  error={errors.admin_name}
                />

                <View style={[layout.row, { gap: spacing[3], flexWrap: "wrap" }]}>
                  <Input
                    label="Administrator Email *"
                    placeholder="principal@yourschool.edu"
                    value={form.admin_email}
                    onChangeText={(v) => setField("admin_email", v)}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    error={errors.admin_email}
                    containerStyle={layout.fill}
                  />
                  <Input
                    label="Administrator Phone"
                    placeholder="Optional direct line"
                    value={form.admin_phone}
                    onChangeText={(v) => setField("admin_phone", v)}
                    containerStyle={layout.fill}
                  />
                </View>
              </>
            )}

            {/* ── STEP 3: REGULATORY DOCUMENTS ── */}
            {step === 3 && (
              <>
                <View style={{ gap: spacing[1] }}>
                  <Text variant="heading" color="primary">
                    Accreditation & Verification Documents
                  </Text>
                  <Text variant="caption" color="muted">
                    Required documentation for {selectedCategory?.label ?? "selected category"} in {form.country}.
                  </Text>
                </View>

                <View style={{ gap: spacing[4] }}>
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
              </>
            )}

            {/* ── STEP 4: REVIEW & SUBMIT ── */}
            {step === 4 && (
              <>
                <View style={{ gap: spacing[1] }}>
                  <Text variant="heading" color="primary">
                    Review Application Before Submission
                  </Text>
                  <Text variant="caption" color="muted">
                    Confirm details carefully. Submission enters GMIS review workflow (`status = submitted`).
                  </Text>
                </View>

                <View style={{ gap: spacing[1] }}>
                  <ReviewRow label="Institution Name" value={form.name} />
                  <ReviewRow label="Portal URL" value={`${form.proposed_slug}.gmis.app`} />
                  <ReviewRow label="Category" value={selectedCategory?.label ?? form.category_key} />
                  <ReviewRow
                    label="Educational Stages"
                    value={form.selected_stages.map((s) => STAGE_LABEL_MAP[s] ?? s).join(", ")}
                  />
                  <ReviewRow label="Hosting Mode" value={form.hosting_mode} />
                  <ReviewRow
                    label="Country & Currency"
                    value={`${form.country} (${form.country_code}) · ${form.currency_code} (${form.currency_minor_units}dp)`}
                  />
                  <ReviewRow label="Timezone / Locale" value={`${form.timezone} · ${form.locale} · ${form.default_language}`} />
                  <ReviewRow label="Founding Admin" value={`${form.admin_name} (${form.admin_email})`} />
                  <ReviewRow
                    label="Attached Docs"
                    value={
                      Object.values(docsByKey)
                        .filter(Boolean)
                        .map((d) => d!.name)
                        .join(", ") || "None"
                    }
                  />
                </View>

                <View style={[layout.row, { flexWrap: "wrap", gap: spacing[1] }]}>
                  {form.selected_stages.map((st) => (
                    <Badge key={st} label={STAGE_LABEL_MAP[st] ?? st} variant="brand" size="xs" />
                  ))}
                </View>
              </>
            )}

            {/* Step Footer Controls */}
            <View
              style={[
                layout.rowBetween,
                {
                  marginTop: spacing[3],
                  paddingTop: spacing[4],
                  borderTopWidth: 1,
                  borderTopColor: colors.border.DEFAULT,
                },
              ]}
            >
              {step > 1 ? (
                <Button
                  label="Previous"
                  variant="secondary"
                  size="md"
                  onPress={() => setStep((s) => Math.max(1, s - 1))}
                />
              ) : (
                <View />
              )}

              {step < STEPS.length ? (
                <Button
                  label="Continue"
                  variant="primary"
                  size="md"
                  iconRight="ui-forward"
                  onPress={() => {
                    if (validateStep(step)) setStep((s) => s + 1);
                  }}
                />
              ) : (
                <Button
                  label="Submit Global Application"
                  variant="primary"
                  size="md"
                  iconLeft="action-save"
                  loading={submitting}
                  onPress={handleSubmit}
                />
              )}
            </View>
          </Card>

          <Text variant="micro" color="muted" align="center" style={{ marginTop: spacing[5] }}>
            GMIS · Built by DAMS Technologies · Global Multi-Tenant Platform ({isDark ? "Dark" : "Light"})
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
  refCard: {
    width: "100%",
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
