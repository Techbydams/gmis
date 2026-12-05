// ============================================================
// GMIS — Set your password (single-use invite / reset link)
// Route: /(tenant)/set-password
//
// The school's own Supabase Auth sends the user here from a single-use link
// (invite or password reset). The link carries a short-lived session in the
// URL fragment; we turn it into a session, ask for a new password and sign
// out. No password is ever generated, e-mailed or stored by GMIS.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { isValidPassword, PASSWORD_RULE_MESSAGE } from "@/lib/helpers";
import { Text, Input, Button, Spinner } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { AuthShell } from "@/components/auth/AuthShell";

type Phase = "checking" | "ready" | "invalid" | "done";

export default function SetPasswordScreen() {
  const router = useRouter();
  const { tenantDb } = useTenant();
  const [phase, setPhase] = useState<Phase>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!tenantDb) return;
    if (Platform.OS !== "web") {
      setPhase("invalid");
      return;
    }
    let cancelled = false;
    (async () => {
      const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const query = new URLSearchParams(window.location.search);
      const fail = () => !cancelled && setPhase("invalid");
      try {
        let ok = false;
        const access = fragment.get("access_token");
        const refresh = fragment.get("refresh_token");
        const code = query.get("code");
        if (fragment.get("error") || query.get("error")) {
          ok = false;
        } else if (access && refresh) {
          const { error: e } = await tenantDb.auth.setSession({ access_token: access, refresh_token: refresh });
          ok = !e;
        } else if (code) {
          const { error: e } = await tenantDb.auth.exchangeCodeForSession(code);
          ok = !e;
        }
        // Remove the tokens from the address bar and history straight away.
        window.history.replaceState(null, "", window.location.pathname);
        if (cancelled) return;
        if (ok) setPhase("ready");
        else fail();
      } catch {
        fail();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantDb]);

  const submit = async () => {
    setError("");
    if (!isValidPassword(password)) return setError(PASSWORD_RULE_MESSAGE);
    if (password !== confirm) return setError("The two passwords do not match");
    if (!tenantDb) return;
    setSaving(true);
    try {
      const { error: e } = await tenantDb.auth.updateUser({ password });
      if (e) {
        setError("Could not save your password. Ask your administrator for a new link.");
        return;
      }
      await tenantDb.auth.signOut();
      setPhase("done");
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  if (phase === "checking") {
    return (
      <AuthShell title="One moment" subtitle="Checking your link…">
        <Spinner />
      </AuthShell>
    );
  }

  if (phase === "invalid") {
    return (
      <AuthShell
        title="This link can't be used"
        subtitle="It has expired or has already been used. Links work once. Ask your school administrator to send a new invite, or use Forgot password on the sign-in page."
      >
        <Button label="Go to sign in" variant="primary" size="lg" full onPress={() => router.replace("/(tenant)/login")} />
      </AuthShell>
    );
  }

  if (phase === "done") {
    return (
      <AuthShell title="Password saved" subtitle="Sign in with your email and your new password.">
        <Button label="Go to sign in" variant="primary" size="lg" full onPress={() => router.replace("/(tenant)/login")} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose your password" subtitle="This link works once. Pick a password you have not used elsewhere.">
      <Input
        label="New password"
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError("");
        }}
        secureTextEntry
        autoCapitalize="none"
        hint={PASSWORD_RULE_MESSAGE}
      />
      <Input
        label="Confirm password"
        value={confirm}
        onChangeText={(v) => {
          setConfirm(v);
          setError("");
        }}
        onSubmitEditing={submit}
        secureTextEntry
        autoCapitalize="none"
        error={error}
      />
      <Text variant="caption" color="muted" style={{ marginBottom: spacing[2] }}>
        After saving you will be asked to sign in.
      </Text>
      <Button label={saving ? "Saving..." : "Save password"} variant="primary" size="lg" full loading={saving} onPress={submit} />
    </AuthShell>
  );
}
