/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Small building blocks shared by the School Structure panels.

import type { ReactNode } from "react";
import { View, TouchableOpacity, StyleSheet } from "react-native";
import { Text, Button } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { brand, spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export function PanelHeader({ title, subtitle, actionLabel, onAction }: {
  title: string; subtitle?: string; actionLabel?: string; onAction?: () => void;
}) {
  return (
    <View style={[layout.rowBetween, { gap: spacing[3], marginBottom: spacing[3] }]}>
      <View style={layout.fill}>
        <Text variant="title" color="primary">{title}</Text>
        {subtitle ? <Text variant="caption" color="muted">{subtitle}</Text> : null}
      </View>
      {actionLabel && onAction ? (
        <Button label={actionLabel} variant="primary" size="sm" iconLeft="action-add" onPress={onAction} />
      ) : null}
    </View>
  );
}

export function ListRow({ children, onEdit, onDelete, isLast, right }: {
  children: ReactNode; onEdit?: () => void; onDelete?: () => void; isLast?: boolean; right?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth, borderBottomColor: colors.border.DEFAULT }]}>
      <View style={layout.fill}>{children}</View>
      {right}
      {onEdit ? (
        <TouchableOpacity onPress={onEdit} accessibilityLabel="Edit" style={[styles.iconBtn, { backgroundColor: colors.bg.hover }]}>
          <Icon name="action-edit" size="sm" color={colors.text.secondary} />
        </TouchableOpacity>
      ) : null}
      {onDelete ? (
        <TouchableOpacity onPress={onDelete} accessibilityLabel="Delete" style={[styles.iconBtn, { backgroundColor: colors.status.errorBg }]}>
          <Icon name="action-delete" size="sm" color={colors.status.error} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function Toggle({ label, hint, value, onChange }: {
  label: string; hint?: string; value: boolean; onChange: (v: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={() => onChange(!value)}
      activeOpacity={0.75}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      style={[layout.row, { gap: spacing[2], marginBottom: spacing[3] }]}
    >
      <Icon name={value ? "ui-radio-on" : "ui-radio-off"} size="md" color={value ? brand.blue : colors.text.muted} />
      <View style={layout.fill}>
        <Text variant="label" color="primary">{label}</Text>
        {hint ? <Text variant="micro" color="muted">{hint}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
      {options.map((o) => (
        <Button
          key={o.value}
          label={o.label}
          size="sm"
          variant={o.value === value ? "primary" : "secondary"}
          onPress={() => onChange(o.value)}
        />
      ))}
    </View>
  );
}

export function EmptyNote({ icon, text }: { icon: IconName; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={[layout.centredH, { paddingVertical: spacing[6], gap: spacing[2] }]}>
      <Icon name={icon} size="xl" color={colors.text.muted} />
      <Text variant="body" color="muted" align="center">{text}</Text>
    </View>
  );
}

/** Supabase/PostgREST error → readable message (rate limits, RLS, uniqueness). */
export function describeDbError(err: { message?: string; code?: string } | null | undefined): string {
  if (!err) return "Something went wrong.";
  if (err.code === "23505") return "That code or name already exists.";
  if (err.code === "42501") return "You don't have permission to do that.";
  if (err.code === "23503") return "It's still in use elsewhere, so it can't be removed.";
  if (err.message?.startsWith("rate_limited")) return "Too many attempts. Please wait a few minutes.";
  return err.message || "Something went wrong.";
}

const styles = StyleSheet.create({
  row:     { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingVertical: spacing[3] },
  iconBtn: { width: spacing[8], height: spacing[8], borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
});
