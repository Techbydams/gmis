// ============================================================
// GMIS — School Login
// Route: /(tenant)/login
// Student, lecturer and parent sign-in. Layout, school branding
// and alignment come from AuthShell; this screen is only the form.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useRef, useEffect } from "react";
import {
  View,
  Animated,
  TouchableOpacity,
  StyleSheet,
} from "react-native";

const GMIS_LOGO_LIGHT = require("@/assets/gmis_logo_light.png");
const GMIS_LOGO_DARK  = require("@/assets/gmis_logo_dark.png");
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter }  from "expo-router";
import { useAuth }    from "@/context/AuthContext";
import { useTenant }  from "@/context/TenantContext";
import { useTerminology } from "@/hooks/useTerminology";
import { isValidEmail } from "@/lib/helpers";
import { Text, Input, Button, Card, useToast } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { useTheme }     from "@/context/ThemeContext";
import { AuthShell, AuthLinks } from "@/components/auth/AuthShell";
import { brand, spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";

type LoginRole = "student" | "lecturer" | "parent";

const ROLE_IDS: LoginRole[] = ["student", "lecturer", "parent"];

export default function SchoolLogin() {
  const router                       = useRouter();
  const { signIn, signInWithMatric } = useAuth();
  const { terms, k12 } = useTerminology();
  // Tabs and wording follow the institution: Pupil/Student, Teacher/Lecturer.
  const ROLES = ROLE_IDS.map((id) => ({ id, label: id === "student" ? terms.learner : id === "lecturer" ? terms.educator : "Parent" }));
  const { tenant, slug }             = useTenant();
  const { colors, isDark }           = useTheme();
  const GMIS_LOGO                    = isDark ? GMIS_LOGO_DARK : GMIS_LOGO_LIGHT;

  const { showToast } = useToast();

  const [role,     setRole]     = useState<LoginRole>("student");
  const [id_,      setId]       = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [errId,    setErrId]    = useState("");
  const [errPass,  setErrPass]  = useState("");

  // ── Role switch: sliding pill ─────────────────────────────
  const [tabsWidth, setTabsWidth] = useState(0);
  const tabPillX   = useRef(new Animated.Value(0)).current;
  const tabInitRef = useRef(false);
  const PAD        = spacing[1];

  useEffect(() => {
    if (tabsWidth === 0) return;
    const idx    = ROLES.findIndex((r) => r.id === role);
    const target = idx * ((tabsWidth - PAD * 2) / ROLES.length) + PAD;
    if (!tabInitRef.current) {
      tabPillX.setValue(target);
      tabInitRef.current = true;
    } else {
      Animated.spring(tabPillX, {
        toValue: target, damping: 22, stiffness: 300, mass: 0.7, useNativeDriver: false,
      }).start();
    }
  }, [role, tabsWidth]);

  const validate = (): boolean => {
    let ok = true;
    if (!id_.trim()) { setErrId(role === "student" ? `Enter ${terms.identifier.toLowerCase()} or email` : "Enter email"); ok = false; }
    if (!password)   { setErrPass("Password is required"); ok = false; }
    else if (password.length < 6) { setErrPass("Password too short"); ok = false; }
    return ok;
  };

  const handleLogin = async () => {
    setErrId(""); setErrPass("");
    if (!validate()) return;
    setLoading(true);
    try {
      let error: string | null = null;
      if (role === "student") {
        const input = id_.trim();
        const result = isValidEmail(input) ? await signIn(input, password) : await signInWithMatric(input, password);
        error = result.error;
      } else {
        error = (await signIn(id_.trim(), password)).error;
      }
      if (error) { showToast({ message: error, variant: "error" }); }
      // Redirect handled by AuthGate in _layout
    } catch { showToast({ message: "Something went wrong. Please try again.", variant: "error" }); }
    finally { setLoading(false); }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle={`Sign in to ${tenant?.name || "your school portal"}`}
      footer={
        <>
          {role === "student" && (
            <Text variant="body" color="secondary" align="center">
              New {terms.learner.toLowerCase()}?{" "}
              <Text variant="body" color="link" weight="semibold" onPress={() => router.push("/signup" as any)}>Create an account</Text>
            </Text>
          )}
          <AuthLinks>
            <Text variant="caption" color="muted" onPress={() => router.push(`/(tenant)/setup?role=${role}` as any)}>Activate account</Text>
            <Text variant="caption" color="muted" onPress={() => router.push("/admin-login" as any)}>Admin sign in</Text>
          </AuthLinks>
        </>
      }
    >
              {/* Role switch */}
              <View
                style={[styles.roleTabs, { backgroundColor: colors.bg.hover, padding: PAD }]}
                onLayout={(e) => setTabsWidth(e.nativeEvent.layout.width)}
              >
                {tabsWidth > 0 && (
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.roleTabPill,
                      { top: PAD, bottom: PAD, backgroundColor: colors.bg.card, width: (tabsWidth - PAD * 2) / ROLES.length, transform: [{ translateX: tabPillX }] },
                    ]}
                  />
                )}
                {ROLES.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => { setRole(r.id); setErrId(""); setId(""); }}
                    activeOpacity={0.85}
                    style={styles.roleTab}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: role === r.id }}
                  >
                    <Text variant="label" weight={role === r.id ? "semibold" : "normal"} color={role === r.id ? "primary" : "muted"}>
                      {r.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Identifier */}
              <Input
                label={role === "student" ? `${terms.identifier} or email` : "Email address"}
                value={id_}
                onChangeText={(v) => { setId(v); setErrId(""); }}
                onSubmitEditing={handleLogin}
                placeholder={role === "student" ? (k12 ? `Your ${terms.identifier.toLowerCase()}` : "e.g. 24EF021030058") : role === "parent" ? "Email linked to your child" : "you@school.edu"}
                autoCapitalize="none"
                keyboardType={role !== "student" ? "email-address" : "default"}
                error={errId}
              />

              {/* Password */}
              <Input
                label="Password"
                value={password}
                onChangeText={(v) => { setPassword(v); setErrPass(""); }}
                onSubmitEditing={handleLogin}
                placeholder="Your password"
                secureTextEntry={!showPass}
                iconRight={showPass ? "auth-eye-off" : "auth-eye"}
                onPressRight={() => setShowPass((v) => !v)}
                error={errPass}
                containerStyle={{ marginBottom: spacing[2] }}
              />
              <TouchableOpacity
                onPress={() => router.push(`/(tenant)/forgot-password?role=${role}` as any)}
                style={styles.forgot}
                activeOpacity={0.7}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Text variant="caption" color="link" weight="medium">Forgot password?</Text>
              </TouchableOpacity>

              <Button
                label={loading ? "Signing in..." : "Sign in"}
                variant="primary" size="lg" full loading={loading} onPress={handleLogin}
              />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  roleTabs: {
    flexDirection: "row", borderRadius: radius.lg,
    marginBottom: spacing[6], position: "relative",
  },
  roleTabPill: {
    position: "absolute", left: 0, borderRadius: radius.md,
    shadowColor: brand.blue, shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
  },
  roleTab: {
    flex: 1, alignItems: "center", justifyContent: "center",
    paddingVertical: spacing[2] + spacing[1], borderRadius: radius.md, zIndex: 1,
  },
  forgot: { alignSelf: "flex-end", marginBottom: spacing[6] },
});
