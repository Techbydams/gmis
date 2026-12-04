// ============================================================
// GMIS — Platform console: per-school access & subscription
// AccessModePicker: Automatic (payment decides) / Always open / Locked.
// SubscriptionSummary: plan, status, paid-until for one school.
// RecordPaymentDialog: offline payment (bank transfer / invoice).
// Every write goes through an MFA-gated, audited RPC (0013).
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { Text, Badge, Button, Input } from "@/components/ui";
import type { BadgeVariant } from "@/components/ui/Badge";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { useT } from "@/lib/i18n";
import { formatCurrencyFromMinor, formatDate } from "@/lib/formatters";
import type { AccessMode, OrgSubscriptionRow, PlanAdminRow } from "@/lib/phase1/api";
import { brand, radius, spacing } from "@/theme/tokens";
import { FadeIn } from "./Motion";

export const SUB_STATUS_VARIANT: Record<string, BadgeVariant> = {
  none: "gray", active: "green", attention: "amber", non_renewing: "amber", cancelled: "red", past_due: "red",
};

export function accessModeOf(override?: string | null): AccessMode {
  return override === "open" ? "open" : override === "locked" ? "locked" : "auto";
}

export function money(minor: number | null | undefined, currency: string | null | undefined, units = 2) {
  if (minor == null || !currency) return "—";
  return formatCurrencyFromMinor(minor, { currencyCode: currency, currencyMinorUnits: units } as any);
}

const MODES: { id: AccessMode; icon: IconName; title: string; hint: string }[] = [
  { id: "auto",   icon: "mk-wallet",     title: "platform.access.auto",   hint: "platform.access.auto_hint" },
  { id: "open",   icon: "status-unlocked", title: "platform.access.open", hint: "platform.access.open_hint" },
  { id: "locked", icon: "status-locked", title: "platform.access.locked", hint: "platform.access.locked_hint" },
];

export function AccessModePicker({ value, onPick, disabled }: { value: AccessMode; onPick: (m: AccessMode) => void; disabled?: boolean }) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View style={styles.modes}>
      {MODES.map((m) => {
        const on = m.id === value;
        const tone = m.id === "locked" ? colors.status.error : brand.blue;
        return (
          <TouchableOpacity
            key={m.id}
            disabled={disabled || on}
            onPress={() => onPick(m.id)}
            activeOpacity={0.8}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[styles.mode, {
              borderColor: on ? tone : colors.border.DEFAULT,
              backgroundColor: on ? (m.id === "locked" ? colors.status.errorBg : brand.blueAlpha10) : colors.bg.card,
            }]}
          >
            <Icon name={m.icon} size="sm" color={on ? tone : colors.text.muted} />
            <View style={styles.flex}>
              <Text variant="label" weight="semibold" color={on ? (m.id === "locked" ? "error" : "brand") : "primary"}>{t(m.title)}</Text>
              <Text variant="micro" color="muted">{t(m.hint)}</Text>
            </View>
            {on && <Icon name="ui-check" size="sm" color={tone} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function SubscriptionSummary({ sub, plan }: { sub?: OrgSubscriptionRow | null; plan?: PlanAdminRow | null }) {
  const { t } = useT();
  const { colors } = useTheme();
  const status = sub?.status ?? "none";
  return (
    <View style={[styles.subCard, { borderColor: colors.border.DEFAULT, backgroundColor: colors.bg.hover }]}>
      <View style={styles.subHead}>
        <Text variant="label" weight="semibold" color="primary" style={styles.flex}>{plan?.name ?? t("platform.sub.none")}</Text>
        <Badge label={t(`platform.sub.status.${status}`)} variant={SUB_STATUS_VARIANT[status] ?? "gray"} size="xs" dot />
      </View>
      {!!sub?.current_period_end && (
        <Text variant="caption" color="secondary">{t("platform.sub.until", { date: formatDate(sub.current_period_end) })}</Text>
      )}
      {!!sub?.amount_minor && (
        <Text variant="micro" color="muted">
          {money(sub.amount_minor, sub.currency_code, plan?.currency_minor_units ?? 2)} · {sub.source === "manual" ? "manual" : "Paystack"}
        </Text>
      )}
    </View>
  );
}

export function RecordPaymentDialog({ visible, orgName, plans, defaultPlanId, onClose, onSubmit }: {
  visible: boolean; orgName: string; plans: PlanAdminRow[]; defaultPlanId?: string | null;
  onClose: () => void; onSubmit: (p: { planId: string; cycles: number; reference: string }) => Promise<void>;
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const [planId, setPlanId] = useState<string>("");
  const [cycles, setCycles] = useState("1");
  const [ref,    setRef]    = useState("");
  const [busy,   setBusy]   = useState(false);

  useEffect(() => {
    if (!visible) return;
    setPlanId(defaultPlanId && plans.some((p) => p.id === defaultPlanId) ? defaultPlanId : plans[0]?.id ?? "");
    setCycles("1"); setRef(""); setBusy(false);
  }, [visible, defaultPlanId, plans]);

  if (!visible) return null;
  const n  = Number(cycles);
  const ok = !!planId && Number.isInteger(n) && n >= 1 && n <= 24 && ref.trim().length >= 3 && !busy;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, styles.wrap]}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg.overlay }]} onPress={busy ? undefined : onClose} />
        <FadeIn style={[styles.dialog, { backgroundColor: colors.bg.elevated, borderColor: colors.border.DEFAULT }]}>
          <Text variant="title" color="primary">{t("platform.sub.record_title", { name: orgName })}</Text>
          <Text variant="body" color="secondary" style={styles.gap}>{t("platform.sub.record_body")}</Text>
          <Text variant="label" color="secondary" weight="semibold">{t("platform.sub.plan")}</Text>
          <View style={styles.planList}>
            {plans.filter((p) => p.is_active).map((p) => {
              const on = p.id === planId;
              return (
                <TouchableOpacity key={p.id} onPress={() => setPlanId(p.id)} activeOpacity={0.8}
                  style={[styles.planRow, { borderColor: on ? brand.blue : colors.border.subtle, backgroundColor: on ? brand.blueAlpha10 : "transparent" }]}>
                  <Text variant="label" color={on ? "brand" : "primary"} weight={on ? "semibold" : "normal"} style={styles.flex}>{p.name}</Text>
                  <Text variant="caption" color="secondary">{money(p.price_minor, p.currency_code, p.currency_minor_units)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Input label={t("platform.sub.cycles")} value={cycles} onChangeText={setCycles} keyboardType="number-pad" />
          <Input label={t("platform.sub.reference")} value={ref} onChangeText={setRef} autoCapitalize="characters" placeholder="BANK-TRF-0001" />
          <View style={styles.actions}>
            <Button label={t("common.cancel")} variant="ghost" onPress={onClose} disabled={busy} style={styles.flex} full />
            <Button
              label={t("platform.sub.record")}
              variant="success"
              loading={busy}
              disabled={!ok}
              style={styles.flex}
              full
              onPress={async () => {
                setBusy(true);
                try { await onSubmit({ planId, cycles: n, reference: ref.trim() }); onClose(); }
                finally { setBusy(false); }
              }}
            />
          </View>
        </FadeIn>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex:     { flex: 1 },
  modes:    { gap: spacing[2] },
  mode:     { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3], borderRadius: radius.lg, borderWidth: 1 },
  subCard:  { padding: spacing[3], borderRadius: radius.lg, borderWidth: 1, gap: spacing[1] },
  subHead:  { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  wrap:     { alignItems: "center", justifyContent: "center", padding: spacing[5] },
  dialog:   { width: "100%", maxWidth: 480, maxHeight: "90%", borderRadius: radius["2xl"], borderWidth: 1, padding: spacing[6], gap: spacing[2] },
  gap:      { marginBottom: spacing[2] },
  planList: { gap: spacing[2], marginBottom: spacing[2] },
  planRow:  { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3], borderRadius: radius.lg, borderWidth: 1 },
  actions:  { flexDirection: "row", gap: spacing[3], marginTop: spacing[2] },
});
