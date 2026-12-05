/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { View, TouchableOpacity, Linking, StyleSheet } from "react-native";
import { Card, Text, Badge, Button, Input, Icon } from "@/components/ui";
import type { BadgeVariant } from "@/components/ui/Badge";
import { useThemeColors } from "@/context/ThemeContext";
import { brand, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { STAGE_LABEL_MAP } from "@/lib/phase1/catalog";
import { ConnectDatabasePanel } from "./ConnectDatabasePanel";
import { runSchoolSetup } from "@/lib/phase1/connect";
import { isTrustedDocumentUrl } from "@/lib/phase1/documents";
import {
  reviewApplicationRpc,
  triggerProvisioningEdgeFunction,
} from "@/lib/phase1/api";
import type {
  ApplicationStatus,
  HostingMode,
  InstitutionApplicationRow,
} from "@/lib/phase1/types";

interface Props {
  applications: InstitutionApplicationRow[];
  onRefresh: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}


const STATUS_BADGE: Record<ApplicationStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: "Draft", variant: "gray" },
  submitted: { label: "Submitted", variant: "amber" },
  under_review: { label: "Under Review", variant: "blue" },
  info_required: { label: "Info Required", variant: "amber" },
  approved: { label: "Approved · Ready", variant: "green" },
  rejected: { label: "Rejected", variant: "red" },
  provisioning: { label: "Provisioning…", variant: "indigo" },
  provision_failed: { label: "Provision Failed", variant: "red" },
  provisioned: { label: "Provisioned", variant: "blue" },
  active: { label: "Active Portal", variant: "green" },
  suspended: { label: "Suspended", variant: "red" },
};

const FILTER_OPTIONS: Array<{ key: "all" | ApplicationStatus; label: string }> = [
  { key: "all", label: "All" },
  { key: "submitted", label: "Submitted" },
  { key: "under_review", label: "Reviewing" },
  { key: "info_required", label: "Info Needed" },
  { key: "approved", label: "Ready to Provision" },
  { key: "provisioning", label: "Provisioning" },
  { key: "provision_failed", label: "Failed" },
  { key: "active", label: "Active" },
  { key: "suspended", label: "Suspended" },
  { key: "rejected", label: "Rejected" },
];

export function ApplicationsPanel({ applications, onRefresh, onToast }: Props) {
  const colors = useThemeColors();
  const [filter, setFilter] = useState<"all" | ApplicationStatus>("all");
  const [search, setSearch] = useState("");
  const [connectOpenFor, setConnectOpenFor] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteOpenFor, setNoteOpenFor] = useState<{
    appId: string;
    mode: "request_info" | "reject";
  } | null>(null);
  const [noteText, setNoteText] = useState("");

  const filtered = applications.filter((a) => {
    const matchFilter = filter === "all" || a.status === filter;
    const q = search.trim().toLowerCase();
    const matchQuery =
      !q ||
      a.name.toLowerCase().includes(q) ||
      a.proposed_slug.toLowerCase().includes(q) ||
      a.country.toLowerCase().includes(q) ||
      a.admin_email.toLowerCase().includes(q);
    return matchFilter && matchQuery;
  });

  const runReviewAction = async (
    appId: string,
    action: "start_review" | "request_info" | "approve" | "reject" | "suspend" | "reactivate",
    notes?: string,
  ) => {
    setBusyId(appId);
    try {
      await reviewApplicationRpc({ applicationId: appId, action, notes });
      setNoteOpenFor(null);
      setNoteText("");
      onToast(
        action === "approve"
          ? "Application approved. Open Connect database to set the school up."
          : `Application updated (${action.replace("_", " ")}).`,
        true,
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to update application", false);
    } finally {
      setBusyId(null);
    }
  };

  const runProvision = async (app: InstitutionApplicationRow, mode?: HostingMode) => {
    setBusyId(app.id);
    try {
      if ((mode ?? app.hosting_mode) === "byo_verified") {
        const r = await runSchoolSetup(app.id);
        onToast(r.message, r.done || r.status === "continue");
        onRefresh();
        return;
      }
      const res = await triggerProvisioningEdgeFunction({
        applicationId: app.id,
        hostingMode: mode ?? app.hosting_mode,
      });
      onToast(
        res.deduplicated
          ? `Job ${res.job_id} already active.`
          : `Provisioning worker queued cleanly (Job ${res.job_id.slice(0, 8)}).`,
        true,
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to dispatch provisioning", false);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={{ gap: spacing[4] }}>
      <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[3] }]}>
        <View>
          <Text variant="heading" color="primary">
            Institution Applications
          </Text>
          <Text variant="caption" color="muted">
            11-state global intake & approval pipeline. Approving creates nothing. Use Connect database (the school's own Supabase project) or, on a paid Supabase plan, Auto-create project.
          </Text>
        </View>
        <Button
          label="Refresh"
          variant="secondary"
          size="sm"
          iconLeft="action-refresh"
          onPress={onRefresh}
        />
      </View>

      <Input
        placeholder="Search by school name, slug, country, or admin email..."
        value={search}
        onChangeText={setSearch}
        iconLeft="action-search"
      />

      <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              onPress={() => setFilter(opt.key)}
              activeOpacity={0.75}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? brand.blueAlpha15 : colors.bg.secondary,
                  borderColor: active ? brand.blue : colors.border.DEFAULT,
                },
              ]}
            >
              <Text
                variant="caption"
                weight={active ? "semibold" : "normal"}
                color={active ? "brand" : "secondary"}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {filtered.length === 0 ? (
        <Card padding="lg">
          <Text variant="body" color="muted" align="center">
            No institution applications match the current filter.
          </Text>
        </Card>
      ) : (
        filtered.map((app) => {
          const badge = STATUS_BADGE[app.status] ?? { label: app.status, variant: "gray" as const };
          const latestJob = app.provisioning_jobs?.[0];
          const isBusy = busyId === app.id;
          const noteDraftOpen = noteOpenFor?.appId === app.id;

          return (
            <Card key={app.id} padding="md" style={{ gap: spacing[3] }}>
              <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[2] }]}>
                <View style={{ flex: 1, minWidth: 220, gap: spacing[1] }}>
                  <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
                    <Text variant="subtitle" color="primary">
                      {app.name}
                    </Text>
                    <Badge label={badge.label} variant={badge.variant} />
                    <Badge
                      label={app.hosting_mode === "byo_verified" ? "BYO Supabase" : "Managed"}
                      variant="outline"
                    />
                  </View>
                  <Text variant="mono" color="brand">
                    {app.proposed_slug}.gmis.app · {app.country} ({app.country_code}) · {app.currency_code} ({app.currency_minor_units}dp)
                  </Text>
                  <Text variant="caption" color="muted">
                    {app.institution_categories?.label ?? "Category"} · TZ {app.timezone} · Lang {app.default_language} · Admin {app.admin_name} ({app.admin_email})
                  </Text>
                </View>
              </View>

              {/* Multi-stage badges */}
              <View style={[layout.row, { flexWrap: "wrap", gap: spacing[1] }]}>
                {(app.selected_stages ?? []).map((st) => (
                  <Badge
                    key={st}
                    label={STAGE_LABEL_MAP[st] ?? st}
                    variant="blue"
                    size="xs"
                  />
                ))}
              </View>

              {/* Submitted regulatory docs */}
              {app.organization_documents && app.organization_documents.length > 0 && (
                <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
                  {app.organization_documents.map((doc) => (
                    <TouchableOpacity
                      key={doc.id}
                      onPress={() => {
                        // Applicant-supplied URL: only open https links on our own storage host.
                        if (isTrustedDocumentUrl(doc.file_url)) void Linking.openURL(doc.file_url as string);
                      }}
                      style={[
                        styles.docLink,
                        {
                          backgroundColor: colors.bg.secondary,
                          borderColor: colors.border.DEFAULT,
                        },
                      ]}
                    >
                      <Icon name="content-file" size="xs" color={colors.text.link} />
                      <Text variant="caption" color="link">
                        {doc.document_type}: {doc.file_name || "document"}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Provisioning job telemetry */}
              {latestJob && (
                <View
                  style={[
                    styles.jobBox,
                    {
                      backgroundColor: colors.bg.secondary,
                      borderColor:
                        latestJob.status === "failed"
                          ? colors.status.errorBorder
                          : colors.border.DEFAULT,
                    },
                  ]}
                >
                  <Text variant="caption" weight="semibold" color="primary">
                    Job {latestJob.id.slice(0, 8)} · {latestJob.status.toUpperCase()} · Attempt #{latestJob.attempt_count}
                    {latestJob.supabase_project_ref ? ` · Ref: ${latestJob.supabase_project_ref}` : ""}
                  </Text>
                  <Text variant="micro" color="muted">
                    Steps completed: {latestJob.completed_steps.length}/7
                    {latestJob.current_step ? ` · Current: ${latestJob.current_step}` : ""}
                  </Text>
                  {latestJob.error_message && (
                    <Text variant="caption" color="error">
                      Error: {latestJob.error_message}
                    </Text>
                  )}
                </View>
              )}

              {app.info_request_message && app.status === "info_required" && (
                <Text variant="caption" color="warning">
                  Info requested: {app.info_request_message}
                </Text>
              )}
              {app.rejection_reason && app.status === "rejected" && (
                <Text variant="caption" color="error">
                  Rejected: {app.rejection_reason}
                </Text>
              )}

              {/* Inline Note / Reason composer */}
              {noteDraftOpen && noteOpenFor && (
                <View style={{ gap: spacing[2] }}>
                  <Input
                    label={
                      noteOpenFor.mode === "request_info"
                        ? "Information requested from applicant"
                        : "Rejection reason (audited)"
                    }
                    placeholder="Enter clear guidance or reason..."
                    value={noteText}
                    onChangeText={setNoteText}
                    multiline
                  />
                  <View style={[layout.row, { gap: spacing[2] }]}>
                    <Button
                      label={noteOpenFor.mode === "request_info" ? "Send Request" : "Confirm Reject"}
                      variant="danger"
                      size="xs"
                      loading={isBusy}
                      disabled={!noteText.trim()}
                      onPress={() => runReviewAction(app.id, noteOpenFor.mode, noteText.trim())}
                    />
                    <Button
                      label="Cancel"
                      variant="ghost"
                      size="xs"
                      onPress={() => {
                        setNoteOpenFor(null);
                        setNoteText("");
                      }}
                    />
                  </View>
                </View>
              )}

              {/* State-Specific Action Controls */}
              <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
                {app.status === "submitted" && (
                  <Button
                    label="Start Review"
                    variant="secondary"
                    size="xs"
                    loading={isBusy}
                    onPress={() => runReviewAction(app.id, "start_review")}
                  />
                )}

                {["submitted", "under_review", "info_required"].includes(app.status) && (
                  <>
                    <Button
                      label="Request Info"
                      variant="secondary"
                      size="xs"
                      disabled={isBusy}
                      onPress={() => {
                        setNoteOpenFor({ appId: app.id, mode: "request_info" });
                        setNoteText("");
                      }}
                    />
                    <Button
                      label="Approve"
                      variant="success"
                      size="xs"
                      iconLeft="status-success"
                      loading={isBusy}
                      onPress={() => runReviewAction(app.id, "approve")}
                    />
                  </>
                )}

                {(app.status === "approved" || app.status === "provision_failed") && (
                  <Button
                    label={connectOpenFor === app.id ? "Hide database form" : "Connect database"}
                    variant="secondary"
                    size="xs"
                    onPress={() => setConnectOpenFor(connectOpenFor === app.id ? null : app.id)}
                  />
                )}

                {app.status === "approved" && (
                  <Button
                    label="Auto-create project (paid plan)"
                    variant="secondary"
                    size="xs"
                    iconLeft="action-save"
                    loading={isBusy}
                    onPress={() => runProvision(app, "managed_create")}
                  />
                )}

                {app.status === "provision_failed" && (
                  <Button
                    label="Retry setup"
                    variant="primary"
                    size="xs"
                    iconLeft="action-refresh"
                    loading={isBusy}
                    onPress={() => runProvision(app)}
                  />
                )}

                {app.status === "active" && (
                  <Button
                    label="Suspend"
                    variant="danger"
                    size="xs"
                    loading={isBusy}
                    onPress={() => runReviewAction(app.id, "suspend", "Suspended via platform console")}
                  />
                )}

                {app.status === "suspended" && (
                  <Button
                    label="Reactivate"
                    variant="success"
                    size="xs"
                    loading={isBusy}
                    onPress={() => runReviewAction(app.id, "reactivate", "Reactivated via platform console")}
                  />
                )}

                {["submitted", "under_review", "info_required", "approved", "provision_failed"].includes(
                  app.status,
                ) && (
                  <Button
                    label="Reject"
                    variant="danger"
                    size="xs"
                    iconLeft="action-cancel"
                    disabled={isBusy}
                    onPress={() => {
                      setNoteOpenFor({ appId: app.id, mode: "reject" });
                      setNoteText("");
                    }}
                  />
                )}
              </View>

              {connectOpenFor === app.id && (app.status === "approved" || app.status === "provision_failed") && (
                <ConnectDatabasePanel
                  applicationId={app.id}
                  schoolName={app.name}
                  onRefresh={onRefresh}
                  onToast={onToast}
                />
              )}
            </Card>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1] + 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  docLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  jobBox: {
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing[1],
  },
});
