// ============================================================
// GMIS — Platform Admin Login
// Route: /console/login (gmis.app only, never a school subdomain)
// Step 1: MASTER Supabase Auth email + password, then an active
//         platform_admins row is required.
// Step 2: two-step verification (TOTP authenticator). First sign-in
//         enrols a factor; later sign-ins answer a challenge. The
//         session must reach aal2 before the console opens, and the
//         0013 RPCs / plan writes refuse anything below aal2.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState } from "react";
import { View, StyleSheet } from "react-native";
import { TotpQr } from "@/components/platform/TotpQr";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";   // master Supabase client
import { isValidEmail } from "@/lib/helpers";
import { PLATFORM_DASHBOARD } from "@/lib/phase1/routes";
import { useT } from "@/lib/i18n";
import { Text, Input, Button } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { AuthShell, AuthLinks } from "@/components/auth/AuthShell";
import { FadeIn } from "@/components/platform/Motion";
import { useTheme } from "@/context/ThemeContext";
import { spacing, radius } from "@/theme/tokens";

// One message for every failure, so the form never reveals whether
// a password was right for an account that is not a platform admin.
const SIGN_IN_FAILED = "Those details don't match an active platform admin account.";

type Step =
  | { kind: "password" }
  | { kind: "enroll"; factorId: string; qr: string; uri?: string; secret: string }
  | { kind: "challenge"; factorId: string };

async function isActiveAdmin(uid: string): Promise<string | null> {
  const { data } = await supabase.from("platform_admins")
    .select("id").eq("supabase_uid", uid).eq("is_active", true).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

export default function PlatformLogin() {
  const router     = useRouter();
  const { colors } = useTheme();
  const { t }      = useT();

  const [step,     setStep]     = useState<Step>({ kind: "password" });
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [code,     setCode]     = useState("");
  const [loading,  setLoading]  = useState(false);
  const [errEmail, setErrEmail] = useState("");
  const [errPass,  setErrPass]  = useState("");
  const [error,    setError]    = useState("");

  // After the password (or for a signed-in admin sent back here at aal1),
  // move to the authenticator step.
  const continueToMfa = async () => {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") { router.replace(PLATFORM_DASHBOARD as any); return; }

    const { data: factors } = await supabase.auth.mfa.listFactors();
    const verified = factors?.totp?.find((f) => f.status === "verified");
    if (verified) { setStep({ kind: "challenge", factorId: verified.id }); return; }

    // Clear half-finished enrolments, then enrol a fresh factor.
    for (const f of factors?.all ?? []) {
      if (f.factor_type === "totp" && f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data: en, error: enErr } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "GMIS console" });
    if (enErr || !en) { setError(enErr?.message ?? SIGN_IN_FAILED); return; }
    setStep({ kind: "enroll", factorId: en.id, qr: en.totp.qr_code, uri: en.totp.uri, secret: en.totp.secret });
  };

  // Already signed in (e.g. the guard sent an aal1 admin back here)?
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user && await isActiveAdmin(user.id)) await continueToMfa();
    })().catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
      const adminId = await isActiveAdmin(authData.user.id);
      if (!adminId) {
        await supabase.auth.signOut();
        setError(SIGN_IN_FAILED);
        return;
      }
      await supabase.from("platform_admins")
        .update({ last_login: new Date().toISOString() } as any)
        .eq("id", adminId);
      setPassword("");
      await continueToMfa();
    } catch {
      setError("Sign-in failed. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (step.kind === "password") return;
    setError("");
    if (!/^\d{6}$/.test(code.trim())) { setError(t("platform.mfa.invalid")); return; }
    setLoading(true);
    try {
      const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.trim() });
      if (vErr) { setError(t("platform.mfa.invalid")); setCode(""); return; }
      router.replace(PLATFORM_DASHBOARD as any);
    } catch {
      setError(t("platform.mfa.invalid"));
    } finally {
      setLoading(false);
    }
  };

  const startOver = async () => {
    await supabase.auth.signOut();
    setStep({ kind: "password" }); setCode(""); setError("");
  };

  const errorBox = !!error && (
    <FadeIn>
      <View style={[styles.box, { backgroundColor: colors.status.errorBg, borderColor: colors.status.errorBorder }]}>
        <Icon name="status-error" size="sm" color={colors.status.error} />
        <Text variant="caption" color="error" style={styles.flex}>{error}</Text>
      </View>
    </FadeIn>
  );

  return (
    <AuthShell
      platform
      title={step.kind === "password" ? "Platform console" : t("platform.mfa.title")}
      subtitle={step.kind === "password" ? "Sign in to manage institutions on GMIS" : undefined}
      tagline="Review applications, provision schools and keep every tenant healthy."
      scrollKey={step.kind}
      footer={
        <AuthLinks>
          {step.kind === "password"
            ? <Text variant="caption" color="muted" onPress={() => router.replace("/" as any)}>Back to gmis.app</Text>
            : <Text variant="caption" color="muted" onPress={startOver}>{t("auth.sign_out")}</Text>}
        </AuthLinks>
      }
    >
      {step.kind === "password" ? (
        <>
          <FadeIn>
            <View style={[styles.box, styles.notice, { backgroundColor: colors.status.infoBg, borderColor: colors.status.infoBorder }]}>
              <Icon name="mk-shield" size="sm" color={colors.status.info} />
              <Text variant="caption" color="secondary" style={styles.flex}>
                Restricted to DAMS Technologies staff. Two-step verification is required, and every action is recorded in the audit log.
              </Text>
            </View>
          </FadeIn>
          <FadeIn delay={80}>
            <Input
              label="Work email" value={email}
              onChangeText={(v) => { setEmail(v); setErrEmail(""); setError(""); }}
              onSubmitEditing={handleLogin} placeholder="you@gmis.app"
              keyboardType="email-address" autoCapitalize="none" autoComplete="email" error={errEmail}
            />
          </FadeIn>
          <FadeIn delay={160}>
            <Input
              label="Password" value={password}
              onChangeText={(v) => { setPassword(v); setErrPass(""); setError(""); }}
              onSubmitEditing={handleLogin} placeholder="Your password"
              secureTextEntry={!showPass} autoComplete="current-password"
              iconRight={showPass ? "auth-eye-off" : "auth-eye"} onPressRight={() => setShowPass((v) => !v)}
              error={errPass}
            />
          </FadeIn>
          {errorBox}
          <FadeIn delay={240}>
            <Button label={loading ? "Signing in..." : "Sign in"} variant="primary" size="lg" full loading={loading} iconLeft="mk-lock" onPress={handleLogin} />
          </FadeIn>
        </>
      ) : (
        <FadeIn motionKey={step.kind}>
          <Text variant="body" color="secondary" align="center" style={styles.lead}>
            {t(step.kind === "enroll" ? "platform.mfa.enroll_body" : "platform.mfa.challenge_body")}
          </Text>
          {step.kind === "enroll" && (
            <View style={styles.qrWrap}>
              <View style={[styles.qr, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
                <TotpQr uri={step.uri} fallbackSvg={step.qr} />
              </View>
              <Text variant="micro" color="muted">{t("platform.mfa.secret")}</Text>
              <Text variant="mono" color="primary" selectable style={styles.secret}>{step.secret}</Text>
            </View>
          )}
          <Input
            label={t("platform.mfa.code")} value={code}
            onChangeText={(v) => { setCode(v.replace(/\D/g, "").slice(0, 6)); setError(""); }}
            onSubmitEditing={handleVerify} keyboardType="number-pad" autoComplete="one-time-code"
            placeholder="123456" maxLength={6}
          />
          {errorBox}
          <Button label={t("platform.mfa.verify")} variant="primary" size="lg" full loading={loading} iconLeft="mk-fingerprint" onPress={handleVerify} />
        </FadeIn>
      )}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  flex:   { flex: 1 },
  box: {
    flexDirection: "row", alignItems: "center", gap: spacing[2],
    padding: spacing[3], borderRadius: radius.lg, borderWidth: 1, marginBottom: spacing[4],
  },
  notice: { marginBottom: spacing[5] },
  lead:   { marginBottom: spacing[5] },
  qrWrap: { alignItems: "center", gap: spacing[2], marginBottom: spacing[5] },
  qr:     { padding: spacing[3], borderRadius: radius.lg, borderWidth: 1 },
  qrImg:  { width: 180, height: 180 },
  secret: { letterSpacing: 1, textAlign: "center" },
});
