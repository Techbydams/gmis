/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /verify-form?code=XXXX — public check of a printed course form (0014).
// Shows only masked details; rate-limited on the server.

import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { Badge, Button, Card, Input, Spinner, Text } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export default function VerifyForm() {
  const params = useLocalSearchParams<{ code?: string }>();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const [code, setCode] = useState(String(params.code ?? ""));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const check = async (c: string) => {
    if (!db || !c.trim()) return;
    setBusy(true); setError(null);
    const { data, error: e } = await db.rpc("verify_course_form", { p_code: c.trim() });
    setBusy(false);
    if (e) { setError(e.message.startsWith("rate_limited") ? "Too many checks. Try again later." : "This school can't check forms yet."); return; }
    setResult(data);
  };
  useEffect(() => { if (params.code && db) check(String(params.code)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [db]);

  return (
    <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: spacing[6], gap: spacing[4], maxWidth: 560, width: "100%", alignSelf: "center" }}>
      <Text variant="title" weight="bold" color="primary">Check a course form</Text>
      <Text variant="caption" color="muted">{tenant?.name ?? ""}</Text>
      <Card>
        <View style={{ gap: spacing[3] }}>
          <Input label="Code on the form" value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" />
          <View style={{ alignSelf: "flex-start" }}><Button label="Check" variant="primary" loading={busy} onPress={() => check(code)} /></View>
        </View>
      </Card>
      {busy ? <Spinner /> : error ? <Card variant="warning"><Text variant="caption">{error}</Text></Card> : result ? (
        <Card>
          <View style={layout.rowBetween}>
            <Text variant="subtitle" color="primary">{result.valid ? "Genuine, approved form" : "No approved form has this code"}</Text>
            <Badge label={result.valid ? "Valid" : "Not found"} variant={result.valid ? "green" : "red"} />
          </View>
          {result.valid ? (
            <View style={{ gap: spacing[1], marginTop: spacing[3] }}>
              <Text variant="caption" color="secondary">Learner: {result.learner} · {result.identifier}</Text>
              <Text variant="caption" color="secondary">{result.session} · {result.semester} · {result.total_credits} credits</Text>
              <Text variant="caption" color="secondary">Approved {result.approved_at ? new Date(result.approved_at).toLocaleDateString() : ""}</Text>
              <Text variant="caption" color="secondary">Courses: {(result.courses ?? []).join(", ")}</Text>
            </View>
          ) : null}
        </Card>
      ) : null}
    </ScrollView>
  );
}
