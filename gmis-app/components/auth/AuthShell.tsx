// ============================================================
// GMIS — Auth shell
// One calm layout for every sign-in screen (login, admin login,
// sign-up, forgot password, account activation).
//  · Desktop web (>= 960px): brand panel left, form right.
//  · Phones / native: a single centred column.
// Screens pass only their form; the shell owns branding,
// spacing and alignment so every auth page lines up the same.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import type { ReactNode } from "react";
import {
  View,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  StyleSheet,
  Image,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Text } from "@/components/ui/Text";
import { SchoolLogo } from "@/components/ui/SchoolLogo";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { brand, marketing, spacing, radius } from "@/theme/tokens";

interface AuthShellProps {
  children:  ReactNode;
  title?:    string;
  subtitle?: string;
  /** Links under the form (e.g. "New student? Create account"). */
  footer?:   ReactNode;
  /** Form column width on wide screens. */
  width?:    number;
  /** Line shown on the brand panel. */
  tagline?:  string;
  /** GMIS-branded (no school yet), e.g. the institution application. */
  platform?: boolean;
  /** Change it (e.g. the step number) to scroll back to the top. */
  scrollKey?: string | number;
}

const SPLIT_AT = 960;
const GMIS_LOGO_LIGHT = require("@/assets/gmis_logo_light.png");
const GMIS_LOGO_DARK  = require("@/assets/gmis_logo_dark.png");

export function AuthShell({
  children,
  title,
  subtitle,
  footer,
  width = 400,
  tagline = "Results, courses, fees and announcements, all in one place.",
  platform = false,
  scrollKey,
}: AuthShellProps) {
  const router            = useRouter();
  const { tenant, slug }  = useTenant();
  const { colors, isDark } = useTheme();
  const { width: winW }   = useResponsive();
  const split             = Platform.OS === "web" && winW >= SPLIT_AT;
  const schoolName        = tenant?.name || (slug ? `${slug}.gmis.app` : "GMIS");

  const form = (
    <View style={[styles.form, { maxWidth: width }]}>
      {!split && platform && (
        <View style={styles.schoolRow}>
          <Image source={isDark ? GMIS_LOGO_DARK : GMIS_LOGO_LIGHT} style={styles.gmisLogo} resizeMode="contain" />
        </View>
      )}
      {!split && !platform && (
        <View style={styles.schoolRow}>
          <SchoolLogo name={schoolName} logoUrl={tenant?.logo_url} size={40} />
          <View style={{ flexShrink: 1 }}>
            <Text variant="label" color="primary" weight="bold" numberOfLines={1}>{schoolName}</Text>
            {!!slug && <Text variant="micro" color="muted" numberOfLines={1}>{slug}.gmis.app</Text>}
          </View>
        </View>
      )}

      {(title || subtitle) && (
        <View style={styles.head}>
          {!!title && <Text variant="heading" color="primary" align="center">{title}</Text>}
          {!!subtitle && <Text variant="body" color="secondary" align="center" style={{ marginTop: spacing[1] }}>{subtitle}</Text>}
        </View>
      )}

      {children}

      {footer && <View style={styles.footer}>{footer}</View>}
    </View>
  );

  const scroller = (
    <ScrollView
      key={scrollKey}
      style={styles.fill}
      contentContainerStyle={[styles.scroll, split && styles.scrollSplit]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {form}
    </ScrollView>
  );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg.primary }]} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {split ? (
          <View style={[styles.fill, styles.row]}>
            <View
              style={[
                styles.panel,
                { backgroundImage: `linear-gradient(150deg, ${brand.blue} 0%, ${brand.indigo} 100%)` } as any,
              ]}
            >
              {platform ? (
                <Image source={GMIS_LOGO_DARK} style={styles.gmisLogo} resizeMode="contain" />
              ) : (
              <View style={styles.panelTop}>
                <View style={styles.panelLogo}>
                  <SchoolLogo name={schoolName} logoUrl={tenant?.logo_url} size={44} />
                </View>
                <View style={styles.fill}>
                  <Text variant="subtitle" style={{ color: marketing.onBrand }} numberOfLines={2}>{schoolName}</Text>
                  {!!slug && <Text variant="caption" style={{ color: marketing.onBrandSoft }}>{slug}.gmis.app</Text>}
                </View>
              </View>
              )}

              <Text variant="display" style={[styles.tagline, { color: marketing.onBrand }]}>{tagline}</Text>

              <View style={styles.panelBottom}>
                <Text variant="caption" style={{ color: marketing.onBrandSoft }}>{platform ? "A product of DAMS Technologies" : "Powered by GMIS"}</Text>
                {!platform && (
                  <TouchableOpacity onPress={() => router.push("/find-school" as any)} hitSlop={8} activeOpacity={0.7}>
                    <Text variant="caption" style={{ color: marketing.onBrandSoft }}>Not your school?</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
            {scroller}
          </View>
        ) : (
          scroller
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Small centred line of links, used under auth forms. */
export function AuthLinks({ children }: { children: ReactNode }) {
  return <View style={styles.links}>{children}</View>;
}

const styles = StyleSheet.create({
  fill:        { flex: 1 },
  row:         { flexDirection: "row" },
  scroll:      { flexGrow: 1, justifyContent: "center", paddingHorizontal: spacing[5], paddingVertical: spacing[8] },
  scrollSplit: { paddingHorizontal: spacing[12] },
  form:        { width: "100%", alignSelf: "center" },
  schoolRow:   { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[3], marginBottom: spacing[8] },
  head:        { marginBottom: spacing[6] },
  footer:      { marginTop: spacing[6], gap: spacing[2], alignItems: "center" },
  links:       { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing[4] },
  panel: {
    width: "42%", maxWidth: 620,
    padding: spacing[12],
    justifyContent: "space-between",
    backgroundColor: brand.blue,
  },
  panelTop:    { flexDirection: "row", alignItems: "center", gap: spacing[4] },
  panelLogo: {
    padding: spacing[1], borderRadius: radius.lg,
    backgroundColor: marketing.onBrandFaint, borderWidth: 1, borderColor: marketing.onBrandLine,
  },
  tagline:     { maxWidth: 460 },
  gmisLogo:    { width: 110, height: 38 },
  panelBottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
