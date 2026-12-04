/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Guardian enters a school-issued code to link another child (Phase 5).

import { useState } from "react";
import { View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Button, Input, useToast } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { claimGuardianCode } from "@/lib/guardians/api";

export function LinkChildCard({ db, onLinked }: { db: SupabaseClient; onLinked: () => void }) {
  const { showToast } = useToast();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (code.trim().length < 8) { showToast({ message: "Enter the full code from the school", variant: "warning" }); return; }
    setBusy(true);
    try {
      const r = await claimGuardianCode(db, code);
      showToast({ message: `Linked to ${r.student_name || "your child"}`, variant: "success" });
      setCode("");
      onLinked();
    } catch (e: any) {
      showToast({ message: e.message, variant: "error" });
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <Text variant="subtitle" color="primary">Link a child</Text>
      <Text variant="caption" color="muted" style={{ marginTop: spacing[1], marginBottom: spacing[3] }}>
        Enter the guardian code the school gave you. Each code works once.
      </Text>
      <View style={{ gap: spacing[3] }}>
        <Input label="Guardian code" value={code} onChangeText={setCode} autoCapitalize="characters" placeholder="e.g. 7F3A9C…" />
        <View style={{ alignSelf: "flex-start" }}>
          <Button label="Link child" variant="primary" size="sm" loading={busy} onPress={submit} />
        </View>
      </View>
    </Card>
  );
}
