/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Small "install this app" card for signed-in users on a school subdomain.
// Web only. Shows ~15 s after sign-in, snoozes 7 d → 30 d → stops (per school).
// Chrome/Edge/Android: one tap calls the captured beforeinstallprompt.
// iOS Safari: Apple does not allow script-triggered install, so we show a
// two-step "Add to Home Screen" hint instead.

import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, View } from "react-native";
import { useSegments } from "expo-router";
import { Text }        from "@/components/ui/Text";
import { Icon }        from "@/components/ui/Icon";
import { Button }      from "@/components/ui/Button";
import { useAuth }     from "@/context/AuthContext";
import { useTenant }   from "@/context/TenantContext";
import { useT }        from "@/lib/i18n";
import { getTenantSlug } from "@/lib/helpers";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { brand, marketing, radius, spacing, zIndex } from "@/theme/tokens";
import {
  SHOW_DELAY_MS, hasNativePrompt, isDue, isIosSafari, isStandalone, readState,
  recordDismissal, recordInstalled, subscribeInstall, triggerNativeInstall,
  wasInstalledThisSession, writeState,
} from "@/lib/pwa/installPrompt";

const PUBLIC_SEGMENTS = new Set(["login", "admin-login", "signup", "setup", "forgot-password", "verify-form"]);

export function InstallPrompt() {
  if (Platform.OS !== "web") return null;
  return <InstallPromptWeb />;
}

function InstallPromptWeb() {
  const { user }   = useAuth();
  const { tenant } = useTenant();
  const segments   = useSegments() as string[];
  const { t }      = useT();
  const reduced    = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [, force] = useState(0);
  const anim = useRef(new Animated.Value(0)).current;

  const slug = tenant?.slug ?? null;
  // Only a real school subdomain (<slug>.gmis.app), never the bare/marketing host.
  const onSchoolHost = Boolean(slug) && getTenantSlug() === slug;
  const afterTenant  = segments[1];
  const onPublicPage = !afterTenant || PUBLIC_SEGMENTS.has(afterTenant);
  const eligible     = Boolean(user) && onSchoolHost && !onPublicPage;

  useEffect(() => subscribeInstall(() => force((n) => n + 1)), []);

  const ios = isIosSafari();
  const canShowKind = () => (hasNativePrompt() ? "native" : ios ? "ios" : null);

  useEffect(() => {
    if (!eligible || !slug) { setOpen(false); return; }
    if (isStandalone() || wasInstalledThisSession()) return;
    const id = setTimeout(() => {
      if (isStandalone() || wasInstalledThisSession()) return;
      if (!isDue(readState(slug), Date.now())) return;
      if (!canShowKind()) return;      // unsupported / in-app browser: stay silent
      setOpen(true);
    }, SHOW_DELAY_MS);
    return () => clearTimeout(id);
  }, [eligible, slug]);

  // Installed while the card is up (appinstalled): close and remember.
  useEffect(() => {
    if (open && wasInstalledThisSession() && slug) {
      writeState(slug, recordInstalled(readState(slug)));
      setOpen(false);
    }
  });

  useEffect(() => {
    if (!open) { anim.setValue(0); return; }
    if (reduced) { anim.setValue(1); return; }
    Animated.timing(anim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [open, reduced]);

  if (!open || !slug) return null;
  const kind = canShowKind();
  if (!kind) return null;

  const dismiss = () => {
    writeState(slug, recordDismissal(readState(slug), Date.now()));
    setOpen(false);
  };
  const install = async () => {
    const accepted = await triggerNativeInstall();
    if (accepted) writeState(slug, recordInstalled(readState(slug)));
    else writeState(slug, recordDismissal(readState(slug), Date.now()));
    setOpen(false);
  };

  const name = tenant?.name ?? "GMIS";
  return (
    <Animated.View
      accessibilityRole="alert"
      style={[
        {
          position: "fixed" as any, left: spacing[4], right: spacing[4], bottom: spacing[4],
          alignSelf: "center", width: "100%", maxWidth: 400, zIndex: zIndex.toast,
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [spacing[6], 0] }) }],
        },
      ]}
    >
      <View
        style={{
          backgroundColor: marketing.glassStrong, borderColor: marketing.glassBorder, borderWidth: 1,
          borderRadius: radius.xl, padding: spacing[4], gap: spacing[3],
          shadowColor: marketing.shadowBlue, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 1, shadowRadius: 24,
          ...({ backdropFilter: "blur(16px)" } as any),
        }}
      >
        <View style={{ flexDirection: "row", gap: spacing[3], alignItems: "flex-start" }}>
          <View style={{ width: spacing[10], height: spacing[10], borderRadius: radius.md, backgroundColor: marketing.blueSoft, alignItems: "center", justifyContent: "center" }}>
            <Icon name="mk-phone" size={20} color={brand.blue} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="label" weight="bold">{t("pwa.install.title", { name })}</Text>
            <Text variant="caption" color="secondary">{t("pwa.install.body")}</Text>
          </View>
          <Pressable onPress={dismiss} accessibilityRole="button" accessibilityLabel={t("common.close")} hitSlop={spacing[2]}>
            <Icon name="ui-close" size={18} color={brand.blue} />
          </Pressable>
        </View>

        {kind === "ios" ? (
          <View style={{ gap: spacing[2] }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[2] }}>
              <Text variant="caption" weight="semibold">1.</Text>
              <Text variant="caption">{t("pwa.install.ios_step1")}</Text>
              <Icon name="action-share" size={16} color={brand.blue} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[2] }}>
              <Text variant="caption" weight="semibold">2.</Text>
              <Text variant="caption">{t("pwa.install.ios_step2")}</Text>
              <Icon name="ui-add" size={16} color={brand.blue} />
            </View>
            <Button label={t("pwa.install.got_it")} variant="secondary" size="sm" full onPress={dismiss} />
          </View>
        ) : (
          <View style={{ flexDirection: "row", gap: spacing[2] }}>
            <View style={{ flex: 1 }}>
              <Button label={t("pwa.install.not_now")} variant="ghost" size="sm" full onPress={dismiss} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={t("pwa.install.cta")} size="sm" full iconLeft="action-download" onPress={install} />
            </View>
          </View>
        )}
      </View>
    </Animated.View>
  );
}
