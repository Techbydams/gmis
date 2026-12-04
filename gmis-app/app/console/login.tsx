// ============================================================
// GMIS — Platform Admin Login
// Route: /platform/login (gmis.app only, never a school subdomain)
// Uses MASTER Supabase Auth (not tenant auth), then requires an
// active platform_admins row. Layout and the looping backdrop come
// from AuthShell, the same shell every GMIS sign-in screen uses.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { View, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";   // master Supabase client
import { isValidEmail } from "@/lib/helpers";
import { PLATFORM_DASHBOARD } from "@/lib/phase1/routes";
import { Text, Input, Button } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { AuthShell, AuthLinks } from "@/components/auth/AuthShell";
import { FadeIn } from "@/components/platform/Motion";
import { useTheme } from "@/context/ThemeContext";
import { spacing, radius } from "@/theme/tokens";

// One message for every failure, so the form never reveals whether
// a password was right for an account that is not a platform admin.
const SIGN_IN_FAILED = "Those details don't match an active platform admin account.";

export default function PlatformLogin() {
  const router     = useRouter();
  const { colors } = useTheme();

  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [errEmail, setErrEmail] = useState("");
  const [errPass,  setErrPass]  = useState("");
  const [error,    setError]    = useState("");

  const handleLogin = async () => {
    setError(""); setErrEmail(""); setErrPass("");
    let ok = true;
    if (!email.trim() || !isValidEmail(email.trim())) { setErrEmail("Enter a valid email address"); ok = false; }
    if (!password) { setErrPass("Password is required"); ok = false; }
    if (!ok) return;

    setLoading(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (authError || !authData.user) {
        setError(authError?.message?.toLowerCase().includes("rate") ? "Too many attempts. Wait a minute and try again." : SIGN_IN_FAILED);
        return;
      }

      const { data: admin } = await supabase
        .from("platform_admins")
        .select("id, is_active")
        .eq("supabase_uid", authData.user.id)
        .eq("is_active", true)
        .maybeSingle();

      if (!admin) {
        await supabase.auth.signOut();
        setError(SIGN_IN_FAILED);
        return;
      }

      await supabase
        .from("platform_admins")
        .update({ last_login: new Date().toISOString() } as any)
        .eq("id", (admin as { id: string }).id);

      router.replace(PLATFORM_DASHBOARD as any);
    } catch {
      setError("Sign-in failed. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      platform
      title="Platform console"
      subtitle="Sign in to manage institutions on GMIS"
      tagline="Review applications, provision schools and keep every tenant healthy."
      footer={
        <AuthLinks>
          <Text variant="caption" color="muted" onPress={() => router.replace("/" as any)}>Back to gmis.app</Text>
        </AuthLinks>
      }
    >
      <FadeIn>
        <View style={[styles.notice, { backgroundColor: colors.status.infoBg, borderColor: colors.status.infoBorder }]}>
          <Icon name="mk-shield" size="sm" color={colors.status.info} />
          <Text variant="caption" color="secondary" style={styles.noticeText}>
            Restricted to DAMS Technologies staff. Every action is recorded in the audit log.
          </Text>
        </View>
      </FadeIn>

      <FadeIn delay={80}>
        <Input
          label="Work email"
          value={email}
          onChangeText={(v) => { setEmail(v); setErrEmail(""); setError(""); }}
          onSubmitEditing={handleLogin}
          placeholder="you@gmis.app"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          error={errEmail}
        />
      </FadeIn>

      <FadeIn delay={160}>
        <Input
          label="Password"
          value={password}
          onChangeText={(v) => { setPassword(v); setErrPass(""); setError(""); }}
          onSubmitEditing={handleLogin}
          placeholder="Your password"
          secureTextEntry={!showPass}
          autoComplete="current-password"
          iconRight={showPass ? "auth-eye-off" : "auth-eye"}
          onPressRight={() => setShowPass((v) => !v)}
          error={errPass}
        />
      </FadeIn>

      {!!error && (
        <FadeIn>
          <View style={[styles.errorBox, { backgroundColor: colors.status.errorBg, borderColor: colors.status.errorBorder }]}>
            <Icon name="status-error" size="sm" color={colors.status.error} />
            <Text variant="caption" color="error" style={styles.noticeText}>{error}</Text>
          </View>
        </FadeIn>
      )}

      <FadeIn delay={240}>
        <Button
          label={loading ? "Signing in..." : "Sign in"}
          variant="primary"
          size="lg"
          full
          loading={loading}
          iconLeft="mk-lock"
          onPress={handleLogin}
        />
      </FadeIn>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row", alignItems: "center", gap: spacing[2],
    padding: spacing[3], borderRadius: radius.lg, borderWidth: 1,
    marginBottom: spacing[5],
  },
  errorBox: {
    flexDirection: "row", alignItems: "center", gap: spacing[2],
    padding: spacing[3], borderRadius: radius.lg, borderWidth: 1,
    marginBottom: spacing[4],
  },
  noticeText: { flex: 1 },
});
