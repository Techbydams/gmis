// ============================================================
// GMIS — Platform console: plans & limits
// The catalogue schools buy from (subscription_plans). Prices are
// stored in minor units with their own currency, so GMIS can sell in
// NGN, GHS, KES, ZAR, USD… Limits feed the school billing page and
// the checkout guard. Writes need an MFA session (RLS, 0013).
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { Text, Badge, Button, Card, Input, EmptyState } from "@/components/ui";
import { useTheme } from "@/context/ThemeContext";
import { useT } from "@/lib/i18n";
import { upsertPlanAdmin, type PlanAdminRow } from "@/lib/phase1/api";
import { brand, radius, spacing } from "@/theme/tokens";
import { FadeIn } from "./Motion";
import { money } from "./AccessControl";

const CYCLES = ["monthly", "quarterly", "biannual", "yearly"] as const;
// Minor units for the currencies GMIS is most likely to bill in (ISO 4217).
const ZERO_DECIMAL = new Set(["XOF", "XAF", "RWF", "UGX", "JPY", "KRW", "GNF"]);

interface Props {
  adminId: string | null;
  plans: PlanAdminRow[];
  onRefresh: () => void;
  onToast: (m: string, ok?: boolean) => void;
}

export function PlansPanel({ adminId, plans, onRefresh, onToast }: Props) {
  const { t } = useT();
  const { colors } = useTheme();
  const [editing, setEditing] = useState<PlanAdminRow | "new" | null>(null);

  return (
    <View style={styles.gap}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text variant="heading" color="primary">{t("platform.plans.title")}</Text>
          <Text variant="body" color="secondary" style={styles.sub}>{t("platform.plans.subtitle")}</Text>
        </View>
        <Button label={t("platform.plans.add")} iconLeft="ui-add" size="sm" onPress={() => setEditing("new")} />
      </View>

      <Card padding="none">
        {plans.length === 0 ? <EmptyState icon="mk-layers" title={t("platform.plans.add")} /> : plans.map((p, i) => (
          <TouchableOpacity key={p.id} onPress={() => setEditing(p)} activeOpacity={0.75}
            style={[styles.row, { borderBottomColor: colors.border.subtle, borderBottomWidth: i < plans.length - 1 ? 1 : 0 }]}>
            <View style={styles.flex}>
              <Text variant="label" weight="semibold" color="primary">{p.name}</Text>
              <Text variant="micro" color="muted">
                {t(`billing.cycle.${p.billing_cycle}`)} · {p.max_students ?? "∞"} / {p.max_lecturers ?? "∞"}
              </Text>
            </View>
            <Text variant="label" weight="bold" color="primary">{money(p.price_minor, p.currency_code, p.currency_minor_units)}</Text>
            <Badge label={t(p.is_active ? "platform.plans.active" : "platform.plans.inactive")} variant={p.is_active ? "green" : "gray"} size="xs" />
          </TouchableOpacity>
        ))}
      </Card>

      <PlanEditor
        plan={editing}
        onClose={() => setEditing(null)}
        onSave={async (draft) => {
          try {
            await upsertPlanAdmin(adminId, draft, editing && editing !== "new" ? editing : undefined);
            onToast(t("platform.plans.saved"), true);
            setEditing(null);
            onRefresh();
          } catch (e) {
            onToast(e instanceof Error && e.message === "mfa_required" ? t("platform.mfa.required") : t("platform.toast.failed"));
          }
        }}
      />
    </View>
  );
}

type Draft = Parameters<typeof upsertPlanAdmin>[1];

function PlanEditor({ plan, onClose, onSave }: { plan: PlanAdminRow | "new" | null; onClose: () => void; onSave: (d: Draft) => Promise<void> }) {
  const { t } = useT();
  const { colors } = useTheme();
  const [name, setName]   = useState("");
  const [key, setKey]     = useState("");
  const [cycle, setCycle] = useState<string>("monthly");
  const [cur, setCur]     = useState("NGN");
  const [price, setPrice] = useState("");
  const [maxS, setMaxS]   = useState("");
  const [maxL, setMaxL]   = useState("");
  const [active, setActive] = useState(true);
  const [busy, setBusy]   = useState(false);
  const [err, setErr]     = useState("");

  useEffect(() => {
    if (!plan) return;
    const p = plan === "new" ? null : plan;
    const units = p?.currency_minor_units ?? 2;
    setName(p?.name ?? ""); setKey(p?.plan_key ?? ""); setCycle(p?.billing_cycle ?? "monthly");
    setCur(p?.currency_code ?? "NGN");
    setPrice(p?.price_minor != null ? String(p.price_minor / 10 ** units) : "");
    setMaxS(p?.max_students != null ? String(p.max_students) : ""); setMaxL(p?.max_lecturers != null ? String(p.max_lecturers) : "");
    setActive(p?.is_active ?? true); setErr(""); setBusy(false);
  }, [plan]);

  if (!plan) return null;

  const save = async () => {
    const code  = cur.trim().toUpperCase();
    const units = ZERO_DECIMAL.has(code) ? 0 : 2;
    const major = Number(price);
    const limit = (v: string) => v.trim() === "" ? null : Math.max(0, Math.floor(Number(v)));
    if (!name.trim() || !/^[A-Z]{3}$/.test(code) || !Number.isFinite(major) || major <= 0
      || [maxS, maxL].some((v) => v.trim() !== "" && !Number.isFinite(Number(v)))) {
      setErr(t("platform.plans.invalid")); return;
    }
    setBusy(true);
    try {
      await onSave({
        ...(plan !== "new" ? { id: plan.id } : {}),
        name: name.trim(), plan_key: key.trim().toLowerCase() || null, billing_cycle: cycle,
        currency_code: code, currency_minor_units: units, price_minor: Math.round(major * 10 ** units),
        max_students: limit(maxS), max_lecturers: limit(maxL), is_active: active,
      });
    } finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, styles.wrap]}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg.overlay }]} onPress={busy ? undefined : onClose} />
        <FadeIn style={[styles.dialog, { backgroundColor: colors.bg.elevated, borderColor: colors.border.DEFAULT }]}>
          <Text variant="title" color="primary">{t(plan === "new" ? "platform.plans.add" : "platform.plans.edit")}</Text>
          <Input label={t("platform.plans.name")} value={name} onChangeText={setName} placeholder="Pro Monthly" />
          <Input label={t("platform.plans.key")} value={key} onChangeText={setKey} autoCapitalize="none" placeholder="pro" />
          <Text variant="label" color="secondary" weight="semibold">{t("platform.plans.cycle")}</Text>
          <View style={styles.chips}>
            {CYCLES.map((c) => (
              <TouchableOpacity key={c} onPress={() => setCycle(c)} activeOpacity={0.75}
                style={[styles.chip, { backgroundColor: c === cycle ? brand.blue : colors.bg.card, borderColor: c === cycle ? brand.blue : colors.border.DEFAULT }]}>
                <Text variant="caption" weight="semibold" color={c === cycle ? "white" : "secondary"}>{t(`billing.cycle.${c}`)}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.pair}>
            <Input containerStyle={styles.flex} label={t("platform.plans.currency")} value={cur} onChangeText={setCur} autoCapitalize="characters" maxLength={3} />
            <Input containerStyle={styles.flex2} label={t("platform.plans.price")} value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
          </View>
          <View style={styles.pair}>
            <Input containerStyle={styles.flex} label={t("platform.plans.max_students")} value={maxS} onChangeText={setMaxS} keyboardType="number-pad" />
            <Input containerStyle={styles.flex} label={t("platform.plans.max_staff")} value={maxL} onChangeText={setMaxL} keyboardType="number-pad" />
          </View>
          <TouchableOpacity onPress={() => setActive((v) => !v)} activeOpacity={0.8} style={styles.activeRow}>
            <Badge label={t(active ? "platform.plans.active" : "platform.plans.inactive")} variant={active ? "green" : "gray"} size="sm" dot />
          </TouchableOpacity>
          {!!err && <Text variant="caption" color="error">{err}</Text>}
          <View style={styles.actions}>
            <Button label={t("common.cancel")} variant="ghost" onPress={onClose} disabled={busy} style={styles.flex} full />
            <Button label={t("common.save")} loading={busy} onPress={save} style={styles.flex} full />
          </View>
        </FadeIn>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex:    { flex: 1 },
  flex2:   { flex: 2 },
  gap:     { gap: spacing[4] },
  head:    { flexDirection: "row", alignItems: "flex-end", gap: spacing[3], flexWrap: "wrap" },
  sub:     { marginTop: spacing[1] },
  row:     { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  wrap:    { alignItems: "center", justifyContent: "center", padding: spacing[5] },
  dialog:  { width: "100%", maxWidth: 520, maxHeight: "92%", borderRadius: radius["2xl"], borderWidth: 1, padding: spacing[6], gap: spacing[2] },
  chips:   { flexDirection: "row", flexWrap: "wrap", gap: spacing[2], marginBottom: spacing[2] },
  chip:    { paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radius.full, borderWidth: 1 },
  pair:    { flexDirection: "row", gap: spacing[3] },
  activeRow: { alignSelf: "flex-start", paddingVertical: spacing[1] },
  actions: { flexDirection: "row", gap: spacing[3], marginTop: spacing[2] },
});
