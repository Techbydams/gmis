// ============================================================
// GMIS â€” Confirm dialog (platform console)
// Every destructive console action goes through this. Optional
// `confirmText`: the admin must type it (e.g. the school slug)
// before the button unlocks, so one stray tap can never lock a
// live school. Fades and springs in; respects reduced motion.
// ============================================================

/* Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â·
   GMIS Â· A product of DAMS Technologies Â· gmis.app
   Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· */

import { useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, StyleSheet, View } from "react-native";
import { Text, Button, Input } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { radius, spacing, zIndex } from "@/theme/tokens";

export interface ConfirmRequest {
  title:        string;
  message:      string;
  confirmLabel: string;
  tone?:        "danger" | "primary" | "success";
  icon?:        IconName;
  /** If set, the admin must type this exactly to enable the button. */
  confirmText?: string;
  /** If set, a free-text field is shown and its value is required. */
  reasonLabel?: string;
  onConfirm:    (reason?: string) => Promise<void> | void;
}

export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const { colors } = useTheme();
  const reduced    = useReducedMotion();
  const t          = useRef(new Animated.Value(0)).current;
  const [typed,  setTyped]  = useState("");
  const [reason, setReason] = useState("");
  const [busy,   setBusy]   = useState(false);

  useEffect(() => {
    if (!request) return;
    setTyped(""); setReason(""); setBusy(false);
    if (reduced) { t.setValue(1); return; }
    t.setValue(0);
    Animated.spring(t, { toValue: 1, damping: 18, stiffness: 220, mass: 0.8, useNativeDriver: true }).start();
  }, [request, reduced, t]);

  if (!request) return null;

  const tone      = request.tone ?? "danger";
  const toneColor = tone === "danger" ? colors.status.error : tone === "success" ? colors.status.success : colors.status.info;
  const toneBg    = tone === "danger" ? colors.status.errorBg : tone === "success" ? colors.status.successBg : colors.status.infoBg;
  const textOk    = !request.confirmText || typed.trim().toLowerCase() === request.confirmText.toLowerCase();
  const reasonOk  = !request.reasonLabel || reason.trim().length > 0;
  const canGo     = textOk && reasonOk && !busy;

  const go = async () => {
    if (!canGo) return;
    setBusy(true);
    try {
      await request.onConfirm(request.reasonLabel ? reason.trim() : undefined);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, styles.wrap]}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg.overlay }]} onPress={busy ? undefined : onClose} />
        <Animated.View
          style={[
            styles.card,
            { backgroundColor: colors.bg.elevated, borderColor: colors.border.DEFAULT },
            {
              opacity: t,
              transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
            },
          ]}
          accessibilityRole="alert"
        >
          <View style={[styles.iconWrap, { backgroundColor: toneBg }]}>
            <Icon name={request.icon ?? (tone === "danger" ? "status-warning" : "status-info")} size="lg" color={toneColor} />
          </View>
          <Text variant="title" color="primary" align="center">{request.title}</Text>
          <Text variant="body" color="secondary" align="center" style={styles.message}>{request.message}</Text>

          {!!request.reasonLabel && (
            <Input
              label={request.reasonLabel}
              value={reason}
              onChangeText={setReason}
              multiline
              placeholder="Visible to the institution"
            />
          )}

          {!!request.confirmText && (
            <Input
              label={`Type ${request.confirmText} to confirm`}
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={request.confirmText}
              onSubmitEditing={go}
            />
          )}

          <View style={styles.actions}>
            <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} style={styles.flex} full />
            <Button
              label={request.confirmLabel}
              variant={tone}
              onPress={go}
              loading={busy}
              disabled={!canGo}
              style={styles.flex}
              full
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap:     { alignItems: "center", justifyContent: "center", padding: spacing[5], zIndex: zIndex.modal },
  card:     { width: "100%", maxWidth: 440, borderRadius: radius["2xl"], borderWidth: 1, padding: spacing[6] },
  iconWrap: { width: spacing[16], height: spacing[16], borderRadius: radius.full, alignItems: "center", justifyContent: "center", alignSelf: "center", marginBottom: spacing[4] },
  message:  { marginTop: spacing[2], marginBottom: spacing[5] },
  actions:  { flexDirection: "row", gap: spacing[3], marginTop: spacing[2] },
  flex:     { flex: 1 },
});

