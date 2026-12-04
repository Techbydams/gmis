// ============================================================
// GMIS — Forgot Password
// Route: /(tenant)/forgot-password
// Supports: student (matric or email), lecturer, parent, admin
// Uses Supabase auth.resetPasswordForEmail via tenant client
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useMemo } from "react";
import { View, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useTenant }  from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { Text, Input, Button } from "@/components/ui";
import { AuthShell } from "@/components/auth/AuthShell";
import { useTheme } from "@/context/ThemeContext";
import { spacing, radius } from "@/theme/tokens";

type ResetRole = "student" | "lecturer" | "parent" | "admin";

const ROLES: { id: ResetRole; label: string }[] = [
  { id: "student",  label: "Student"  },
  { id: "lecturer", label: "Lecturer" },
  { id: "parent",   label: "Parent"   },
  { id: "admin",    label: "Admin"    },
];

type Step = "form" | "sent";

export default function ForgotPassword() {
  const router              = useRouter();
  const { role: roleParam } = useLocalSearchParams<{ role?: string }>();
  const { tenant, slug }    = useTenant();
  const { colors }          = useTheme();

  const initialRole: ResetRole =
    (["student", "lecturer", "parent", "admin"].includes(roleParam || "") ? roleParam as ResetRole : "student");

  const [role,     setRole]     = useState<ResetRole>(initialRole);
  const [input,    setInput]    = useState("");
  const [loading,  setLoading]  = useState(false);
  const [step,     setStep]     = useState<Step>("form");
  const [errInput, setErrInput] = useState("");
  const [sentTo,   setSentTo]   = useState("");

  const db = useMemo(
    () => tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null,
    [tenant, slug]
  );

  const isStudentMatric = (v: string) =>
    role === "student" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

  const validate = (): boolean => {
    const v = input.trim();
    if (!v) {
      setErrInput(role === "student" ? "Enter your matric number or email" : "Enter your email address");
      return false;
    }
    // If not student or student using email, validate email format
    if (role !== "student" || !isStudentMatric(v)) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
        setErrInput("Enter a valid email address");
        return false;
      }
    }
    return true;
  };

  const handleReset = async () => {
    setErrInput("");
    if (!validate() || !db) return;
    setLoading(true);

    try {
      let email = input.trim().toLowerCase();

      // For students entering matric number, resolve their email safely via RPC
      if (isStudentMatric(input)) {
        const { data: rpcRows, error: rpcErr } = await db.rpc("lookup_student_by_matric", {
          p_matric: input.trim().toUpperCase(),
        });

        const resolvedEmail = Array.isArray(rpcRows) ? rpcRows[0]?.email : (rpcRows as any)?.email;
        if (rpcErr || !resolvedEmail) {
          setErrInput("Matric number not found. Try your email address instead.");
          setLoading(false);
          return;
        }
        email = String(resolvedEmail).trim().toLowerCase();
      }

      // Trigger Supabase password reset — sends email to the address
      const { error } = await (db as any).auth.resetPasswordForEmail(email, {
        redirectTo: `https://${slug}.gmis.app/reset-password`,
      });

      if (error) {
        // Supabase doesn't reveal if email exists (security), but surface real errors
        if (!error.message?.toLowerCase().includes("not found")) {
          setErrInput(error.message || "Could not send reset email. Please try again.");
          setLoading(false);
          return;
        }
      }

      // Always show success (avoids email enumeration)
      setSentTo(email);
      setStep("sent");
    } catch {
      setErrInput("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const back = (
    <Text variant="body" color="link" weight="semibold" onPress={() => router.back()}>Back to sign in</Text>
  );

  if (step === "sent") {
    return (
      <AuthShell
        title="Check your email"
        subtitle={`We sent a reset link to ${sentTo}. It expires in 1 hour, so check your spam folder if it isn't in your inbox.`}
        footer={back}
      >
        <Button label="Back to sign in" variant="primary" size="lg" full onPress={() => router.back()} />
        <TouchableOpacity
          onPress={() => { setStep("form"); setInput(""); setSentTo(""); }}
          style={{ marginTop: spacing[4], alignItems: "center" }}
          activeOpacity={0.7}
        >
          <Text variant="caption" color="link">Use a different email</Text>
        </TouchableOpacity>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="We'll email you a link to choose a new one."
      footer={back}
    >
      <View style={[styles.pills, { backgroundColor: colors.bg.hover }]}>
        {ROLES.map((r) => (
          <TouchableOpacity
            key={r.id}
            onPress={() => { setRole(r.id); setInput(""); setErrInput(""); }}
            activeOpacity={0.8}
            style={[styles.pill, role === r.id && { backgroundColor: colors.bg.card }]}
          >
            <Text variant="label" weight={role === r.id ? "semibold" : "normal"} color={role === r.id ? "primary" : "muted"}>
              {r.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Input
        label={role === "student" ? "Matric number or email" : "Email address"}
        value={input}
        onChangeText={(v) => { setInput(v); setErrInput(""); }}
        onSubmitEditing={handleReset}
        placeholder={role === "student" ? "e.g. 24EF021030058" : "you@email.com"}
        autoCapitalize="none"
        keyboardType={role === "student" ? "default" : "email-address"}
        error={errInput}
      />

      <Button
        label={loading ? "Sending..." : "Send reset link"}
        variant={role === "admin" ? "gold" : "primary"}
        size="lg"
        full
        loading={loading}
        onPress={handleReset}
        style={{ marginTop: spacing[2] }}
      />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: "row", borderRadius: radius.lg, padding: spacing[1], marginBottom: spacing[6] },
  pill:  { flex: 1, alignItems: "center", paddingVertical: spacing[2] + spacing[1], borderRadius: radius.md },
});
