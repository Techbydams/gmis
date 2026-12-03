// ============================================================
// GMIS — Account Setup (Hardened Phase 0)
// Route: /(tenant)/setup?role=admin|lecturer|parent|student
//
// Zero direct unauthenticated SELECT/UPDATE on lecturers/admin_users/students.
// Uses Supabase Auth sign-up / verified sign-in followed by the authoritative
// SECURITY DEFINER RPC `claim_institution_account(p_role TEXT)`.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useTenant }       from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { isValidEmail, isValidPassword, PASSWORD_RULE_MESSAGE } from "@/lib/helpers";
import {
  Text, Input, Button, Card, Spinner,
} from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import {
  brand, spacing, radius, fontSize, fontWeight, sizes,
} from "@/theme/tokens";
import { layout } from "@/styles/shared";

type SetupRole = "admin" | "lecturer" | "parent" | "student";

const ROLE_CONFIG: Record<SetupRole, {
  title: string;
  subtitle: string;
  hint: string;
  icon: "user-admin" | "user-lecturer" | "user-parent" | "user-student";
}> = {
  admin: {
    title:    "Set up your admin account",
    subtitle: "Verify your institutional email and set your password to activate your admin portal.",
    hint:     "Use the exact email registered in GMIS admin records. Email verification is required before activation.",
    icon:     "user-admin",
  },
  lecturer: {
    title:    "Activate your lecturer account",
    subtitle: "Enter the email your admin registered for you and set your password.",
    hint:     "Enter the exact email your admin used when adding you. Email verification is required before claiming your profile.",
    icon:     "user-lecturer",
  },
  parent: {
    title:    "Set up your parent account",
    subtitle: "Enter the parent email registered on your ward's profile, then set your password.",
    hint:     "Enter the exact parent email linked by your school. Verify your email to link your wards.",
    icon:     "user-parent",
  },
  student: {
    title:    "Activate your student account",
    subtitle: "Set up login credentials for your pre-registered or bulk-imported student profile.",
    hint:     "Enter the exact email registered for you by your school admissions/ICT office and verify it to activate.",
    icon:     "user-student",
  },
};

export default function SetupAccount() {
  const router                         = useRouter();
  const { role: roleParam }            = useLocalSearchParams<{ role?: string }>();
  const { tenant, slug, loading: tenantLoading } = useTenant();
  const { colors }                     = useTheme();

  const role = (["admin", "lecturer", "parent", "student"].includes(roleParam || "")
    ? (roleParam as SetupRole)
    : null);

  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [confirm,  setConfirm]  = useState("");
  const [fullName, setFullName] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [showConf, setShowConf] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [awaitingVerify, setAwaitingVerify] = useState(false);
  const [errors,   setErrors]   = useState<Record<string, string>>({});
  const [toast,    setToast]    = useState<{ msg: string; type: "error" | "success" } | null>(null);

  const showToast = (msg: string, type: "error" | "success" = "error") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 5000);
  };

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!fullName.trim())                 e.fullName = "Full name is required";
    if (!email.trim() || !isValidEmail(email)) e.email = "Valid email address is required";
    if (!password)                        e.password = "Password is required";
    else if (!isValidPassword(password))  e.password = PASSWORD_RULE_MESSAGE;
    if (password !== confirm)             e.confirm  = "Passwords do not match";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const claimProfile = async (db: ReturnType<typeof getTenantClient>, setupRole: SetupRole) => {
    const { data, error: rpcErr } = await db.rpc("claim_institution_account", {
      p_role: setupRole,
    });

    if (rpcErr || !data?.success) {
      await db.auth.signOut().catch(() => {});
      const msg = rpcErr?.message || `No unclaimed active ${setupRole} record found for your verified email.`;
      showToast(msg);
      return false;
    }

    const claimed = Number((data as any).claimed_count || 1);
    if (setupRole === "parent") {
      showToast(`Account activated! Linked ${claimed} student ward record(s).`, "success");
    } else {
      showToast(`${setupRole.charAt(0).toUpperCase() + setupRole.slice(1)} account activated!`, "success");
    }

    setTimeout(() => {
      if (setupRole === "admin") {
        router.replace("/(tenant)/(admin)/dashboard");
      } else {
        router.replace("/(tenant)/login");
      }
    }, 1400);
    return true;
  };

  const handleSetup = async () => {
    if (!role || !validate() || !tenant || !slug) return;
    setLoading(true);

    const db         = getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug);
    const cleanEmail = email.trim().toLowerCase();

    try {
      const { data: signUpData, error: signUpError } = await db.auth.signUp({
        email:    cleanEmail,
        password,
        options:  { data: { full_name: fullName.trim(), role } },
      });

      if (signUpError) {
        if (signUpError.message.toLowerCase().includes("already registered")) {
          const { data: signInData, error: signInErr } = await db.auth.signInWithPassword({
            email: cleanEmail,
            password,
          });
          if (signInErr) {
            if (signInErr.message.toLowerCase().includes("email not confirmed")) {
              setAwaitingVerify(true);
              showToast("Please verify your email via the link sent to your inbox, then tap Complete Activation.");
            } else {
              showToast("An account with this email already exists. Please use your password or sign in.");
            }
            return;
          }
          if (!signInData.user?.email_confirmed_at) {
            setAwaitingVerify(true);
            await db.auth.signOut().catch(() => {});
            showToast("Verify your email first, then tap Complete Activation.");
            return;
          }
          await claimProfile(db, role);
          return;
        }
        showToast(signUpError.message);
        return;
      }

      // If Supabase returned a confirmed session immediately (confirmation disabled)
      if (signUpData?.session && signUpData?.user?.email_confirmed_at) {
        await claimProfile(db, role);
        return;
      }

      // Otherwise wait for user to click verification email
      setAwaitingVerify(true);
      showToast("Verification email sent! Confirm your email, then click Complete Activation.", "success");
    } catch (err) {
      console.error("Setup error:", err);
      showToast("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteVerifiedClaim = async () => {
    if (!role || !tenant || !slug) return;
    setLoading(true);
    const db         = getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug);
    const cleanEmail = email.trim().toLowerCase();

    try {
      const { data: signInData, error: signInErr } = await db.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInErr) {
        showToast(
          signInErr.message.toLowerCase().includes("email not confirmed")
            ? "Email is not confirmed yet. Click the verification link in your inbox first."
            : signInErr.message
        );
        return;
      }

      if (!signInData.user?.email_confirmed_at) {
        showToast("Please verify your email link before activating.");
        await db.auth.signOut().catch(() => {});
        return;
      }

      await claimProfile(db, role);
    } catch {
      showToast("Could not complete activation. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (tenantLoading) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary }]}>
        <Spinner size="lg" label="Loading..." />
      </View>
    );
  }

  if (!role) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary, paddingHorizontal: spacing[6] }]}>
        <Icon name="content-link" size="3xl" color={colors.text.muted} />
        <Text variant="title" color="primary" align="center" style={{ marginTop: spacing[4], marginBottom: spacing[2] }}>
          Invalid setup link
        </Text>
        <Text variant="body" color="secondary" align="center" style={{ marginBottom: spacing[5], maxWidth: 320 }}>
          This setup link is invalid or has expired. Please contact your administrator.
        </Text>
        <Button label="← Back to login" variant="secondary" size="md" onPress={() => router.push("/(tenant)/login")} />
      </View>
    );
  }

  const config = ROLE_CONFIG[role];

  return (
    <KeyboardAvoidingView
      style={[layout.fill, { backgroundColor: colors.bg.primary }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {toast && (
        <View
          style={[
            styles.toast,
            {
              backgroundColor: toast.type === "error" ? colors.status.errorBg : colors.status.successBg,
              borderColor:     toast.type === "error" ? colors.status.errorBorder : colors.status.successBorder,
            },
          ]}
        >
          <Icon
            name={toast.type === "error" ? "status-error" : "status-success"}
            size="sm"
            color={toast.type === "error" ? colors.status.error : colors.status.success}
          />
          <Text style={{ flex: 1, fontSize: fontSize.sm, color: toast.type === "error" ? colors.status.error : colors.status.success, marginLeft: spacing[2] }}>
            {toast.msg}
          </Text>
        </View>
      )}

      <ScrollView
        contentContainerStyle={[styles.scroll, layout.centredH]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.inner}>
          {tenant && (
            <View style={[styles.schoolBanner, { backgroundColor: brand.blue }]}>
              <View style={styles.schoolLogo}>
                <Text style={{ fontWeight: fontWeight.black, fontSize: fontSize.sm, color: "#fff" }}>
                  {(tenant.name || slug || "G").slice(0, 2).toUpperCase()}
                </Text>
              </View>
              <View style={layout.fill}>
                <Text style={{ fontWeight: fontWeight.bold, color: "#fff", fontSize: fontSize.base }}>
                  {tenant.name}
                </Text>
                <Text style={{ fontSize: fontSize.xs, color: "rgba(255,255,255,0.65)" }}>
                  {slug}.gmis.app
                </Text>
              </View>
            </View>
          )}

          <View style={[layout.centredH, { marginBottom: spacing[6] }]}>
            <View style={[styles.roleIcon, { backgroundColor: colors.bg.hover, borderColor: colors.border.DEFAULT }]}>
              <Icon name={config.icon} size="2xl" color={brand.blue} />
            </View>
            <Text variant="title" color="primary" align="center" style={{ marginBottom: spacing[2] }}>
              {config.title}
            </Text>
            <Text variant="body" color="secondary" align="center" style={{ maxWidth: 360 }}>
              {config.subtitle}
            </Text>
          </View>

          <Card padding="none" style={styles.card}>
            {awaitingVerify ? (
              <View style={{ gap: spacing[4] }}>
                <View style={[styles.infoBanner, { backgroundColor: colors.status.infoBg, borderColor: colors.status.infoBorder, marginBottom: 0 }]}>
                  <Icon name="status-info" size="sm" color={colors.status.info} filled />
                  <Text style={{ flex: 1, fontSize: fontSize.xs, color: colors.status.info, marginLeft: spacing[2], lineHeight: 18 }}>
                    Check <Text style={{ fontWeight: fontWeight.bold }}>{email.trim().toLowerCase()}</Text> and click the verification link before completing activation.
                  </Text>
                </View>

                <Button
                  label={loading ? "Verifying..." : "I've verified my email — Complete activation"}
                  variant="primary"
                  size="lg"
                  full
                  loading={loading}
                  onPress={handleCompleteVerifiedClaim}
                />

                <Button
                  label="Edit details"
                  variant="secondary"
                  size="md"
                  full
                  onPress={() => setAwaitingVerify(false)}
                />
              </View>
            ) : (
              <>
                <Input
                  label="Full name *"
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Dr. Jane Smith"
                  iconLeft="user-account"
                  error={errors.fullName}
                />

                <Input
                  label="Email address *"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@institution.edu"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  iconLeft="nav-chat"
                  error={errors.email}
                />

                <Input
                  label="Create password *"
                  value={password}
                  onChangeText={setPassword}
                  placeholder="8+ chars, letters & numbers"
                  secureTextEntry={!showPass}
                  autoComplete="new-password"
                  iconLeft="auth-password"
                  iconRight={showPass ? "auth-eye-off" : "auth-eye"}
                  onPressRight={() => setShowPass((v) => !v)}
                  error={errors.password}
                />

                <Input
                  label="Confirm password *"
                  value={confirm}
                  onChangeText={setConfirm}
                  placeholder="Repeat password"
                  secureTextEntry={!showConf}
                  autoComplete="new-password"
                  iconLeft="auth-password"
                  iconRight={showConf ? "auth-eye-off" : "auth-eye"}
                  onPressRight={() => setShowConf((v) => !v)}
                  error={errors.confirm}
                />

                <View style={[styles.infoBanner, { backgroundColor: colors.status.infoBg, borderColor: colors.status.infoBorder }]}>
                  <Icon name="status-info" size="sm" color={colors.status.info} filled />
                  <Text style={{ flex: 1, fontSize: fontSize.xs, color: colors.status.info, marginLeft: spacing[2], lineHeight: 18 }}>
                    {config.hint}
                  </Text>
                </View>

                <Button
                  label={loading ? "Activating..." : `Activate ${role} account`}
                  variant="primary"
                  size="lg"
                  full
                  loading={loading}
                  onPress={handleSetup}
                />
              </>
            )}
          </Card>

          <View style={[layout.row, { justifyContent: "center", marginTop: spacing[4] }]}>
            <Text variant="caption" color="muted">
              Already set up?{" "}
              <Text variant="caption" color="link" weight="bold" onPress={() => router.push("/(tenant)/login")}>
                Sign in →
              </Text>
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow:          1,
    paddingVertical:   spacing[8],
    paddingHorizontal: spacing[5],
  },
  inner: {
    width:    "100%",
    maxWidth: 480,
  },
  toast: {
    position:          "absolute",
    top:               spacing[12],
    left:              spacing[4],
    right:             spacing[4],
    zIndex:            100,
    flexDirection:     "row",
    alignItems:        "center",
    paddingHorizontal: spacing[4],
    paddingVertical:   spacing[3],
    borderRadius:      radius.lg,
    borderWidth:       1,
  },
  schoolBanner: {
    flexDirection:     "row",
    alignItems:        "center",
    gap:               spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical:   spacing[3],
    marginBottom:      spacing[5],
    borderRadius:      radius.xl,
  },
  schoolLogo: {
    width:           sizes.brandIconSize,
    height:          sizes.brandIconSize,
    borderRadius:    radius.md,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems:      "center",
    justifyContent:  "center",
    flexShrink:      0,
  },
  roleIcon: {
    width:        sizes.iconCircle,
    height:       sizes.iconCircle,
    borderRadius: sizes.iconCircle / 2,
    alignItems:   "center",
    justifyContent: "center",
    borderWidth:  1,
    marginBottom: spacing[4],
  },
  card: {
    paddingHorizontal: spacing[6],
    paddingVertical:   spacing[6],
  },
  infoBanner: {
    flexDirection:     "row",
    alignItems:        "flex-start",
    paddingHorizontal: spacing[3],
    paddingVertical:   spacing[2] + spacing[1],
    borderRadius:      radius.lg,
    borderWidth:       1,
    marginBottom:      spacing[5],
  },
});
