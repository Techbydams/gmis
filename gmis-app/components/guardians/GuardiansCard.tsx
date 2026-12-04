/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Admin: guardians of one learner (Phase 5). Shows links, permission switches,
// and issues single-use guardian codes (shown once, never stored in clear).

import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import {
  GUARDIAN_PERMS, createGuardianLink, hasGuardians, listGuardianLinks, updateGuardianLink,
  type GuardianLinkRow,
} from "@/lib/guardians/api";

const RELATIONSHIPS = ["mother", "father", "guardian", "grandparent", "aunt", "uncle", "sibling", "sponsor"]
  .map((r) => ({ value: r, label: r.charAt(0).toUpperCase() + r.slice(1) }));

export function ToggleChip({ label, on, onPress, disabled }: { label: string; on: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="switch" accessibilityState={{ checked: on, disabled }}>
      <Badge label={label} variant={on ? "green" : "gray"} size="xs" />
    </Pressable>
  );
}

export function GuardiansCard({ db, studentId }: { db: SupabaseClient; studentId: string }) {
  const { showToast } = useToast();
  const [ready, setReady] = useState<boolean | null>(null);
  const [links, setLinks] = useState<GuardianLinkRow[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", relationship: "guardian", primary: false, emergency: false, pay: false });
  const [issued, setIssued] = useState<{ code: string; expires_at: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const ok = await hasGuardians(db);
    setReady(ok);
    if (ok) setLinks(await listGuardianLinks(db, studentId).catch(() => []));
  }, [db, studentId]);
  useEffect(() => { load(); }, [load]);

  if (ready !== true) return null;

  const toggle = async (l: GuardianLinkRow, key: keyof GuardianLinkRow) => {
    const next = { [key]: !l[key] } as Partial<GuardianLinkRow>;
    setLinks((cur) => cur.map((x) => (x.id === l.id ? { ...x, ...next } : x)));
    try { await updateGuardianLink(db, l.id, next); }
    catch (e: any) { showToast({ message: e.message ?? "Could not update", variant: "error" }); load(); }
  };

  const invite = async (name = form.name, email = form.email) => {
    if (!name.trim()) { showToast({ message: "Enter the guardian's name", variant: "warning" }); return; }
    setBusy(true);
    try {
      const r = await createGuardianLink(db, {
        studentId, fullName: name.trim(), email: email.trim() || undefined, phone: form.phone.trim() || undefined,
        relationship: form.relationship,
        flags: { is_primary: form.primary, is_emergency_contact: form.emergency, can_make_payments: form.pay },
      });
      setIssued({ ...r, name: name.trim() });
      setAdding(false);
      setForm({ name: "", email: "", phone: "", relationship: "guardian", primary: false, emergency: false, pay: false });
      await load();
    } catch (e: any) {
      showToast({ message: e.message ?? "Could not create the link", variant: "error" });
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <View style={[layout.rowBetween, { marginBottom: spacing[3] }]}>
        <Text variant="subtitle" color="primary">Parents & guardians</Text>
        <Button label={adding ? "Cancel" : "Add guardian"} variant="ghost" size="sm" onPress={() => setAdding(!adding)} />
      </View>

      {issued ? (
        <View style={{ gap: spacing[1], marginBottom: spacing[3] }}>
          <Text variant="label" color="primary">Code for {issued.name}</Text>
          <Text variant="title" color="brand" selectable>{issued.code}</Text>
          <Text variant="micro" color="muted">
            Share it privately. It works once and expires {new Date(issued.expires_at).toLocaleDateString()}. The guardian activates a
            parent account with this code (or enters it under “Link a child”). It will not be shown again.
          </Text>
        </View>
      ) : null}

      {adding ? (
        <View style={{ gap: spacing[3], marginBottom: spacing[4] }}>
          <Input label="Full name *" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />
          <Input label="Email" value={form.email} onChangeText={(v) => setForm({ ...form, email: v })} keyboardType="email-address" autoCapitalize="none" />
          <Input label="Phone" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" />
          <SelectModal label="Relationship" value={form.relationship} options={RELATIONSHIPS} onChange={(v) => setForm({ ...form, relationship: v })} />
          <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
            <ToggleChip label="Primary" on={form.primary} onPress={() => setForm({ ...form, primary: !form.primary })} />
            <ToggleChip label="Emergency contact" on={form.emergency} onPress={() => setForm({ ...form, emergency: !form.emergency })} />
            <ToggleChip label="Can pay fees" on={form.pay} onPress={() => setForm({ ...form, pay: !form.pay })} />
          </View>
          <View style={{ alignSelf: "flex-start" }}>
            <Button label="Create link & code" variant="primary" size="sm" loading={busy} onPress={() => invite()} />
          </View>
        </View>
      ) : null}

      {links.length === 0 ? (
        <Text variant="caption" color="muted">No guardians linked yet.</Text>
      ) : (
        <View style={{ gap: spacing[4] }}>
          {links.map((l) => (
            <View key={l.id} style={{ gap: spacing[2], opacity: l.is_active ? 1 : 0.5 }}>
              <View style={layout.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text variant="label" color="primary">{l.guardians?.full_name ?? "Guardian"} · {l.relationship}</Text>
                  <Text variant="micro" color="muted">{[l.guardians?.email, l.guardians?.phone].filter(Boolean).join(" · ") || "No contact details"}</Text>
                </View>
                <Badge label={l.verified_at ? "Verified" : "Code pending"} variant={l.verified_at ? "green" : "amber"} size="xs" />
              </View>
              <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
                <ToggleChip label="Primary" on={l.is_primary} onPress={() => toggle(l, "is_primary")} />
                <ToggleChip label="Emergency" on={l.is_emergency_contact} onPress={() => toggle(l, "is_emergency_contact")} />
                <ToggleChip label="Pickup" on={l.pickup_authorized} onPress={() => toggle(l, "pickup_authorized")} />
                {GUARDIAN_PERMS.map((p) => (
                  <ToggleChip key={p.key} label={p.label} on={l[p.key]} onPress={() => toggle(l, p.key)} />
                ))}
              </View>
              <View style={[layout.row, { gap: spacing[2] }]}>
                {!l.verified_at && l.guardians ? (
                  <Button label="New code" variant="ghost" size="sm" loading={busy}
                    onPress={() => invite(l.guardians!.full_name, l.guardians!.email ?? "")} />
                ) : null}
                <Button label={l.is_active ? "Remove access" : "Restore access"} variant="ghost" size="sm" onPress={() => toggle(l, "is_active")} />
              </View>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}
