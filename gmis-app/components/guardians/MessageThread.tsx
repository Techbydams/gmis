/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// One guardian ↔ teacher conversation about one learner (Phase 5).

import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { ScrollView, View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Button, Input, useToast } from "@/components/ui";
import { useTheme } from "@/context/ThemeContext";
import { brand, radius, spacing } from "@/theme/tokens";
import { listMessages, markThreadRead, sendMessage, type GuardianMessage } from "@/lib/guardians/api";

export function MessageThread({ db, me, studentId, guardianId, lecturerId, title }: {
  db: SupabaseClient; me: "guardian" | "teacher"; studentId: string; guardianId: string; lecturerId: string; title: string;
}) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [msgs, setMsgs] = useState<GuardianMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    const all = await listMessages(db, { studentId, guardianId, lecturerId }).catch(() => []);
    setMsgs(all);
    if (all.some((m) => m.sender_role !== me && !m.read_at)) markThreadRead(db, studentId, guardianId, lecturerId).catch(() => {});
  }, [db, studentId, guardianId, lecturerId, me]);
  useEffect(() => { load(); }, [load]);

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    try {
      await sendMessage(db, { student_id: studentId, guardian_id: guardianId, lecturer_id: lecturerId, sender_role: me, body });
      setDraft("");
      await load();
      setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
    } catch (e: any) {
      showToast({ message: e.message, variant: "error" });
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <Text variant="subtitle" color="primary" style={{ marginBottom: spacing[3] }}>{title}</Text>
      <ScrollView ref={scroller} style={{ maxHeight: 420 }} contentContainerStyle={{ gap: spacing[2] }}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
        {msgs.length === 0 ? (
          <Text variant="caption" color="muted">No messages yet. Say hello.</Text>
        ) : msgs.map((m) => {
          const mine = m.sender_role === me;
          return (
            <View key={m.id} style={{
              alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "82%",
              backgroundColor: mine ? brand.blueAlpha15 : colors.bg.secondary,
              borderRadius: radius.lg, paddingVertical: spacing[2], paddingHorizontal: spacing[3],
            }}>
              <Text variant="body" color="primary">{m.body}</Text>
              <Text variant="micro" color="muted" style={{ marginTop: spacing[1] }}>
                {new Date(m.created_at).toLocaleString()}{mine && m.read_at ? " · Read" : ""}
              </Text>
            </View>
          );
        })}
      </ScrollView>
      <View style={{ gap: spacing[2], marginTop: spacing[3] }}>
        <Input label="Message" value={draft} onChangeText={setDraft} multiline placeholder="Write a message…" maxLength={4000} />
        <View style={{ alignSelf: "flex-end" }}>
          <Button label="Send" variant="primary" size="sm" loading={busy} onPress={send} />
        </View>
      </View>
    </Card>
  );
}
