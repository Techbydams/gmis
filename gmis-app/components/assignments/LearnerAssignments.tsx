/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Assignments for one learner. Students submit (text + one file); parents view.

import { useCallback, useEffect, useState } from "react";
import { View, Linking } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useInstitutionFormat } from "@/hooks/useInstitutionFormat";
import { Card, Text, Badge, Button, Input, BottomSheet, Spinner, useToast } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote, describeDbError } from "@/components/academic/shared";
import {
  listAssignments, listSubmissions, submitAssignment, pickAndUpload, signedUrl, isOverdue,
  type AssignmentRow, type SubmissionRow,
} from "@/lib/assignments/api";

export function LearnerAssignments({ db, studentId, canSubmit }: { db: SupabaseClient; studentId: string; canSubmit: boolean }) {
  const fmt = useInstitutionFormat();
  const { showToast } = useToast();
  const [items, setItems] = useState<AssignmentRow[] | null>(null);
  const [subs, setSubs] = useState<Record<string, SubmissionRow>>({});
  const [open, setOpen] = useState<AssignmentRow | null>(null);
  const [answer, setAnswer] = useState("");
  const [file, setFile] = useState<{ path: string; name: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await listAssignments(db);
      // RLS already limits to this learner's (or ward's) assignments; filter to the selected learner for parents with several wards.
      const s = await listSubmissions(db, list.map((a) => a.id));
      setSubs(Object.fromEntries(s.filter((x) => x.student_id === studentId).map((x) => [x.assignment_id, x])));
      setItems(list);
    } catch (e: any) { setItems([]); showToast({ message: describeDbError(e), variant: "error" }); }
  }, [db, studentId, showToast]);

  useEffect(() => { load(); }, [load]);

  const openFile = async (path: string) => {
    try { await Linking.openURL(await signedUrl(db, path)); } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
  };

  const submit = async () => {
    if (!open) return;
    if (!answer.trim() && !file) { showToast({ message: "Write an answer or attach a file", variant: "warning" }); return; }
    setBusy("submit");
    try {
      await submitAssignment(db, open.id, answer.trim(), file?.path ?? null);
      showToast({ message: "Submitted", variant: "success" });
      setOpen(null); setAnswer(""); setFile(null); load();
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setBusy(null); }
  };

  if (items === null) return <Spinner label="Loading..." />;
  if (items.length === 0) return <Card><EmptyNote icon="content-file" text="No assignments right now." /></Card>;

  return (
    <View style={{ gap: spacing[3] }}>
      {items.map((a) => {
        const s = subs[a.id];
        const state = s?.score !== null && s?.score !== undefined ? { label: `Graded ${s.score}/${a.max_score}`, v: "green" as const }
          : s ? { label: s.is_late ? "Submitted late" : "Submitted", v: "blue" as const }
          : a.status === "closed" ? { label: "Closed", v: "gray" as const }
          : isOverdue(a) ? { label: "Overdue", v: "red" as const } : { label: "To do", v: "amber" as const };
        return (
          <Card key={a.id}>
            <View style={[layout.rowBetween, { gap: spacing[2] }]}>
              <View style={layout.fill}>
                <Text variant="subtitle" color="primary">{a.title}</Text>
                <Text variant="micro" color="muted">{a.courses?.course_name}{a.due_at ? ` · due ${fmt.dateTime(a.due_at)}` : ""}</Text>
              </View>
              <Badge label={state.label} variant={state.v} size="xs" />
            </View>
            {a.instructions ? <Text variant="caption" color="secondary" style={{ marginTop: spacing[2] }}>{a.instructions}</Text> : null}
            <View style={[layout.rowWrap, { gap: spacing[2], marginTop: spacing[2] }]}>
              {a.attachment_path ? <Button label="Brief" size="xs" variant="ghost" iconLeft="content-file" onPress={() => openFile(a.attachment_path!)} /> : null}
              {s?.attachment_path ? <Button label="My file" size="xs" variant="ghost" iconLeft="content-file" onPress={() => openFile(s.attachment_path!)} /> : null}
              {canSubmit && a.status === "published" && (s?.score === null || !s) ? (
                <Button label={s ? "Edit submission" : "Submit"} size="xs" variant="primary" onPress={() => { setOpen(a); setAnswer(s?.body ?? ""); setFile(null); }} />
              ) : null}
            </View>
            {s?.feedback ? <Text variant="caption" color="muted" style={{ marginTop: spacing[1] }}>Feedback: {s.feedback}</Text> : null}
          </Card>
        );
      })}

      <BottomSheet visible={!!open} onClose={() => setOpen(null)} scrollable>
        {open && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{open.title}</Text>
            <Input label="Your answer" value={answer} onChangeText={setAnswer} multiline placeholder="Type your answer here" />
            <View style={[layout.row, { gap: spacing[2], alignItems: "center" }]}>
              <Button label={file ? "Replace file" : "Attach file"} size="sm" variant="secondary" iconLeft="action-upload" loading={busy === "file"}
                onPress={async () => {
                  setBusy("file");
                  try { const up = await pickAndUpload(db, `assignments/${open.id}/${studentId}`); if (up) setFile(up); }
                  catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
                  finally { setBusy(null); }
                }} />
              {file ? <Text variant="micro" color="muted">{file.name}</Text> : null}
            </View>
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Submit" variant="primary" loading={busy === "submit"} onPress={submit} />
              <Button label="Cancel" variant="secondary" onPress={() => setOpen(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </View>
  );
}
