/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// GMIS — Group portal sign-in (Phase 7)
// Route: /group/login (gmis.app only)
// 1. MASTER Supabase Auth email + password; an active group_admins row
//    is required.
// 2. Accounts created by GMIS start with a temporary password: the
//    admin chooses their own before anything else.
// 3. Two-step verification (TOTP), as in the console. Group data is
//    only readable at aal2 (RLS 0015 + the group-portal function).
// ============================================================

import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TotpQr } from "@/components/platform/TotpQr";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { isValidEmail, isValidPassword, PASSWORD_RULE_MESSAGE } from "@/lib/helpers";
import { fetchMyGroupMemberships, touchGroupLogin } from "@/lib/groups/api";
import { GROUP_DASHBOARD } from "@/lib/groups/routes";
import { useT } from "@/lib/i18n";
import { Button, Input, Text } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { AuthLinks, AuthShell } from "@/components/auth/AuthShell";
import { FadeIn } from "@/components/platform/Motion";
import { useTheme } from "@/context/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

type Step =
  | { kind: "password" }
  | { kind: "new_password" }
  | { kind: "enroll"; factorId: string; qr: string; uri?: string; secret: string }
  | { kind: "challenge"; factorId: string };

export default function GroupLogin() {
  const router     = useRouter();
  const { colors } = useTheme();
  const { t }      = useT();

  const [step,     setStep]     = useState<Step>({ kind: "password" });
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [next,     setNext]     = useState("");
  const [confirm,  setConfirm]  = useState("");
  const [showPass, setShowPass] = useState(false);
  const [code,     setCode]     = useState("");
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState("");

  const openDashboard = async () => {
    await touchGroupLogin().catch(() => {});
    router.replace(GROUP_DASHBOARD as any);
  };

  // After the password (and any password change), the authenticator step.
  const continueToMfa = async () => {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") { await openDashboard(); return; }
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const verified = factors?.totp?.find((f) => f.status === "verified");
    if (verified) { setStep({ kind: "challenge", factorId: verified.id }); return; }
    for (const f of factors?.all ?? []) {
      if (f.factor_type === "totp" && f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data: en, error: enErr } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "GMIS group" });
    if (enErr || !en) { setError(t("group.sign_in_failed")); return; }
    setStep({ kind: "enroll", factorId: en.id, qr: en.totp.qr_code, uri: en.totp.uri, secret: en.totp.secret });
  };

  const afterPassword = async (mustChange: boolean) => {
    if (mustChange) { setStep({ kind: "new_password" }); return; }
    await continueToMfa();
  };

  // Resume for a signed-in group admin the guard sent back here.
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      if ((await fetchMyGroupMemberships()).length === 0) return;
      await afterPassword(!!user.user_metadata?.must_change_password);
    })().catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogin = async () => {
    setError("");
    if (!isValidEmail(email.trim()) || !password) { setError(t("group.sign_in_failed")); return; }
    setLoading(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (authError || !data.user) {
        setError(authError?.message?.toLowerCase().includes("rate") ? t("group.too_many") : t("group.sign_in_failed"));
        return;
      }
      if ((await fetchMyGroupMemberships()).length === 0) {
        await supabase.auth.signOut();
        setError(t("group.sign_in_failed"));
        return;
      }
      setPassword("");
      await afterPassword(!!data.user.user_metadata?.must_change_password);
    } catch {
      setError(t("group.sign_in_failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleNewPassword = async () => {
    setError("");
    if (!isValidPassword(next)) { setError(PASSWORD_RULE_MESSAGE); return; }
    if (next !== confirm) { setError(t("group.passwords_differ")); return; }
    setLoading(true);
    try {
      const { error: upErr } = await supabase.auth.updateUser({ password: next, data: { must_change_password: false } });
      if (upErr) { setError(upErr.message); return; }
      setNext(""); setConfirm("");
      await continueToMfa();
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (step.kind !== "enroll" && step.kind !== "challenge") return;
    setError("");
    if (!/^\d{6}$/.test(code.trim())) { setError(t("platform.mfa.invalid")); return; }
    setLoading(true);
    try {
      const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.trim() });
      if (vErr) { setError(t("platform.mfa.invalid")); setCode(""); return; }
      await openDashboard();
    } catch {
      setError(t("platform.mfa.invalid"));
    } finally {
      setLoading(false);
    }
  };

  const startOver = async () => {
    await supabase.auth.signOut();
    setStep({ kind: "password" }); setCode(""); setError(""); setNext(""); setConfirm("");
  };

  const errorBox = !!error && (
    <FadeIn>
      <View style={[styles.box, { backgroundColor: colors.status.errorBg, borderColor: colors.status.errorBorder }]}>
        <Icon name="status-error" size="sm" color={colors.status.error} />
        <Text variant="caption" color="error" style={styles.flex}>{error}</Text>
      </View>
    </FadeIn>
  );

  const title = step.kind === "password" ? t("group.portal_title")
    : step.kind === "new_password" ? t("group.new_password_title") : t("platform.mfa.title");

  return (
    <AuthShell
      platform
      title={title}
      subtitle={step.kind === "password" ? t("group.portal_subtitle") : undefined}
      tagline={t("group.tagline")}
      scrollKey={step.kind}
      footer={
        <AuthLinks>
          {step.kind === "password"
            ? <Text variant="caption" color="muted" onPress={() => router.replace("/" as any)}>{t("group.back")}</Text>
            : <Text variant="caption" color="muted" onPress={startOver}>{t("group.sign_out")}</Text>}
        </AuthLinks>
      }
    >
      {step.kind === "password" && (
        <>
          <FadeIn>
            <View style={[styles.box, styles.notice, { backgroundColor: colors.status.infoBg, borderColor: colors.status.infoBorder }]}>
              <Icon name="mk-network" size="sm" color={colors.status.info} />
              <Text variant="caption" color="secondary" style={styles.flex}>{t("group.notice")}</Text>
            </View>
          </FadeIn>
          <Input label={t("group.email")} value={email} onChangeText={(v) => { setEmail(v); setError(""); }}
            onSubmitEditing={handleLogin} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          <Input label={t("group.password")} value={password} onChangeText={(v) => { setPassword(v); setError(""); }}
            onSubmitEditing={handleLogin} secureTextEntry={!showPass} autoComplete="current-password"
            iconRight={showPass ? "auth-eye-off" : "auth-eye"} onPressRight={() => setShowPass((v) => !v)} />
          {errorBox}
          <Button label={loading ? t("group.signing_in") : t("group.sign_in")} variant="primary" size="lg" full
            loading={loading} iconLeft="mk-lock" onPress={handleLogin} />
        </>
      )}

      {step.kind === "new_password" && (
        <FadeIn motionKey={step.kind}>
          <Text variant="body" color="secondary" align="center" style={styles.lead}>{t("group.new_password_body")}</Text>
          <Input label={t("group.new_password")} value={next} onChangeText={(v) => { setNext(v); setError(""); }}
            secureTextEntry={!showPass} autoComplete="new-password"
            iconRight={showPass ? "auth-eye-off" : "auth-eye"} onPressRight={() => setShowPass((v) => !v)} />
          <Input label={t("group.confirm_password")} value={confirm} onChangeText={(v) => { setConfirm(v); setError(""); }}
            onSubmitEditing={handleNewPassword} secureTextEntry={!showPass} autoComplete="new-password" />
          {errorBox}
          <Button label={t("group.save_password")} variant="primary" size="lg" full loading={loading} iconLeft="auth-password" onPress={handleNewPassword} />
        </FadeIn>
      )}

      {(step.kind === "enroll" || step.kind === "challenge") && (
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
          <Input label={t("platform.mfa.code")} value={code}
            onChangeText={(v) => { setCode(v.replace(/\D/g, "").slice(0, 6)); setError(""); }}
            onSubmitEditing={handleVerify} keyboardType="number-pad" autoComplete="one-time-code" placeholder="123456" maxLength={6} />
          {errorBox}
          <Button label={t("platform.mfa.verify")} variant="primary" size="lg" full loading={loading} iconLeft="mk-fingerprint" onPress={handleVerify} />
        </FadeIn>
      )}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  flex:   { flex: 1 },
  box:    { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[3], borderRadius: radius.lg, borderWidth: 1, marginBottom: spacing[4] },
  notice: { marginBottom: spacing[5] },
  lead:   { marginBottom: spacing[5] },
  qrWrap: { alignItems: "center", gap: spacing[2], marginBottom: spacing[5] },
  qr:     { padding: spacing[3], borderRadius: radius.lg, borderWidth: 1 },
  qrImg:  { width: 180, height: 180 },
  secret: { letterSpacing: 1, textAlign: "center" },
});
