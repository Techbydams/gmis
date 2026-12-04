/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Assignments (migration 0009): data access + private file handling.
// Files live in the private "assignments" bucket:
//   assignments/{assignment_id}/brief/{file}          — teacher
//   assignments/{assignment_id}/{student_id}/{file}   — that student
// Downloads use short-lived signed URLs.

import type { SupabaseClient } from "@supabase/supabase-js";
import * as DocumentPicker from "expo-document-picker";

export interface AssignmentRow {
  id: string; course_id: string; class_section_id: string | null; period_id: string | null; component_id: string | null;
  title: string; instructions: string | null; due_at: string | null; max_score: number; attachment_path: string | null;
  status: "draft" | "published" | "closed"; created_at: string;
  courses?: { course_code: string; course_name: string } | null;
  class_sections?: { name: string } | null;
}
export interface SubmissionRow {
  id: string; assignment_id: string; student_id: string; body: string | null; attachment_path: string | null;
  submitted_at: string; is_late: boolean; score: number | null; feedback: string | null; graded_at: string | null;
}

const A_COLS = "id, course_id, class_section_id, period_id, component_id, title, instructions, due_at, max_score, attachment_path, status, created_at, courses(course_code, course_name), class_sections(name)";

export async function hasAssignments(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from("assignments").select("id").limit(1);
  return !(error && (error.code === "42P01" || error.code === "PGRST205"));
}

export async function listAssignments(db: SupabaseClient): Promise<AssignmentRow[]> {
  const { data, error } = await db.from("assignments").select(A_COLS).order("due_at", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as any;
}

export async function listSubmissions(db: SupabaseClient, assignmentIds: string[]): Promise<SubmissionRow[]> {
  if (assignmentIds.length === 0) return [];
  const { data, error } = await db.from("assignment_submissions").select("*").in("assignment_id", assignmentIds);
  if (error) throw error;
  return (data ?? []) as any;
}

export async function submitAssignment(db: SupabaseClient, assignmentId: string, body: string, attachmentPath?: string | null) {
  const { error } = await db.rpc("submit_assignment", { p_assignment_id: assignmentId, p_body: body, p_attachment_path: attachmentPath ?? null });
  if (error) throw error;
}

export async function gradeSubmission(db: SupabaseClient, submissionId: string, score: number, feedback: string) {
  const { error } = await db.rpc("grade_submission", { p_submission_id: submissionId, p_score: score, p_feedback: feedback });
  if (error) throw error;
}

/** Pick a file and upload it to the given folder of the private bucket. Returns the storage path (or null if cancelled). */
export async function pickAndUpload(db: SupabaseClient, folder: string): Promise<{ path: string; name: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain",
           "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  if ((a.size ?? 0) > 10 * 1024 * 1024) throw new Error("File is larger than 10 MB");
  const safe = a.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const path = `${folder}/${Date.now()}-${safe}`;
  const body: Blob | ArrayBuffer = (a as any).file ?? (await fetch(a.uri).then((r) => r.arrayBuffer()));
  const { error } = await db.storage.from("assignments").upload(path, body, { contentType: a.mimeType || "application/octet-stream", upsert: false });
  if (error) throw error;
  return { path, name: a.name };
}

export async function signedUrl(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from("assignments").createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw error ?? new Error("Could not open file");
  return data.signedUrl;
}

export const isOverdue = (a: AssignmentRow) => !!a.due_at && new Date(a.due_at).getTime() < Date.now();
