/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Learner safety profile (Phase 5). Admins edit; homeroom teachers and
// primary / emergency guardians read. RLS hides it from everyone else.

import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Button, Input, useToast } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { getSafetyProfile, hasGuardians, saveSafetyProfile, type SafetyProfile } from "@/lib/guardians/api";

const contactsToText = (c: SafetyProfile["emergency_contacts"]) =>
  (c ?? []).map((x) => [x.name, x.phone, x.relationship].filter(Boolean).join(", ")).join("\n");
const textToContacts = (t: string): SafetyProfile["emergency_contacts"] =>
  t.split("\n").map((l) => l.split(",").map((p) => p.trim())).filter((p) => p[0])
    .map(([name, phone = "", relationship]) => ({ name, phone, ...(relationship ? { relationship } : {}) }));

export function SafetyCard({ db, studentId, editable }: { db: SupabaseClient; studentId: string; editable: boolean }) {
  const { showToast } = useToast();
  const [ready, setReady] = useState<boolean | null>(null);
  const [form, setForm] = useState({ medical: "", allergies: "", blood: "", contacts: "" });
  const [exists, setExists] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const ok = await hasGuardians(db);
    setReady(ok);
    if (!ok) return;
    const p = await getSafetyProfile(db, studentId).catch(() => null);
    setExists(!!p);
    setForm({ medical: p?.medical_notes ?? "", allergies: p?.allergies ?? "", blood: p?.blood_group ?? "", contacts: contactsToText(p?.emergency_contacts ?? []) });
  }, [db, studentId]);
  useEffect(() => { load(); }, [load]);

  if (ready !== true || (!editable && !exists)) return null;

  const save = async () => {
    setSaving(true);
    try {
      await saveSafetyProfile(db, {
        student_id: studentId, medical_notes: form.medical.trim() || null, allergies: form.allergies.trim() || null,
        blood_group: form.blood.trim() || null, emergency_contacts: textToContacts(form.contacts),
      });
      showToast({ message: "Safety profile saved", variant: "success" });
      setExists(true);
    } catch (e: any) {
      showToast({ message: e.message ?? "Could not save", variant: "error" });
    } finally { setSaving(false); }
  };

  return (
    <Card>
      <View style={[layout.rowBetween, { marginBottom: spacing[2] }]}>
        <Text variant="subtitle" color="primary">Health & safety</Text>
      </View>
      <Text variant="micro" color="muted" style={{ marginBottom: spacing[3] }}>
        Private. Visible only to administrators, the class teacher, and primary or emergency guardians.
      </Text>
      <View style={{ gap: spacing[3] }}>
        <Input label="Allergies" value={form.allergies} editable={editable} onChangeText={(v) => setForm({ ...form, allergies: v })} />
        <Input label="Blood group" value={form.blood} editable={editable} onChangeText={(v) => setForm({ ...form, blood: v })} placeholder="e.g. O+" />
        <Input label="Medical notes" value={form.medical} editable={editable} multiline onChangeText={(v) => setForm({ ...form, medical: v })} />
        <Input label="Emergency contacts (one per line: name, phone, relationship)" value={form.contacts} editable={editable}
          multiline onChangeText={(v) => setForm({ ...form, contacts: v })} />
        {editable ? (
          <View style={{ alignSelf: "flex-start" }}>
            <Button label="Save safety profile" variant="primary" size="sm" loading={saving} onPress={save} />
          </View>
        ) : null}
      </View>
    </Card>
  );
}
