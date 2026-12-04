// ============================================================
// GMIS — Admin Login
// Route: /(tenant)/admin-login
// For school administrators only. Same calm layout as the
// student login (AuthShell); the gold button marks it as admin.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useEffect } from "react";
import { TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useAuth }   from "@/context/AuthContext";
import { Text, Input, Button, useToast } from "@/components/ui";
import { AuthShell, AuthLinks } from "@/components/auth/AuthShell";
import { isValidEmail } from "@/lib/helpers";
import { spacing } from "@/theme/tokens";

export default function AdminLogin() {
  const router              = useRouter();
  const { signIn, user, loading: authLoading } = useAuth();
  const { showToast }       = useToast();

  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [errEmail, setErrEmail] = useState("");
  const [errPass,  setErrPass]  = useState("");

  // Already signed in as admin → dashboard
  useEffect(() => {
    if (!authLoading && user?.role === "admin") {
      router.replace("/(tenant)/(admin)/dashboard");
    }
  }, [user, authLoading]);

  const validate = (): boolean => {
    let ok = true;
    if (!email.trim()) { setErrEmail("Email is required"); ok = false; }
    else if (!isValidEmail(email)) { setErrEmail("Enter a valid email address"); ok = false; }
    if (!password) { setErrPass("Password is required"); ok = false; }
    else if (password.length < 6) { setErrPass("Password too short"); ok = false; }
    return ok;
  };

  const handleLogin = async () => {
    setErrEmail(""); setErrPass("");
    if (!validate()) return;
    setLoading(true);
    try {
      const { error } = await signIn(email.trim().toLowerCase(), password);
      if (error) {
        const wrong = error.includes("Incorrect") || error.includes("Invalid");
        showToast({ message: wrong ? "Wrong email or password." : error, variant: "error" });
        setLoading(false);
      }
      // Success: the effect above redirects once the role resolves.
    } catch {
      showToast({ message: "Network error. Please try again.", variant: "error" });
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Admin sign in"
      subtitle="For school administrators and staff with admin access."
      tagline="Approvals, results, fees and settings for your whole institution."
      footer={
        <AuthLinks>
          <Text variant="caption" color="muted" onPress={() => router.push("/(tenant)/setup?role=admin" as any)}>First-time setup</Text>
          <Text variant="caption" color="muted" onPress={() => router.push("/(tenant)/login" as any)}>Student or lecturer sign in</Text>
        </AuthLinks>
      }
    >
      <Input
        label="Email address"
        value={email}
        onChangeText={(v) => { setEmail(v); setErrEmail(""); }}
        onSubmitEditing={handleLogin}
        placeholder="admin@institution.edu"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        error={errEmail}
      />
      <Input
        label="Password"
        value={password}
        onChangeText={(v) => { setPassword(v); setErrPass(""); }}
        onSubmitEditing={handleLogin}
        placeholder="Your password"
        secureTextEntry={!showPass}
        autoComplete="password"
        iconRight={showPass ? "auth-eye-off" : "auth-eye"}
        onPressRight={() => setShowPass((v) => !v)}
        error={errPass}
        containerStyle={{ marginBottom: spacing[2] }}
      />
      <TouchableOpacity
        onPress={() => router.push("/(tenant)/forgot-password?role=admin" as any)}
        style={styles.forgot}
        activeOpacity={0.7}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      >
        <Text variant="caption" color="link" weight="medium">Forgot password?</Text>
      </TouchableOpacity>
      <Button
        label={loading ? "Signing in..." : "Sign in"}
        variant="gold" size="lg" full loading={loading} onPress={handleLogin}
      />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  forgot: { alignSelf: "flex-end", marginBottom: spacing[6] },
});
