/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useCallback, useEffect, useState } from "react";
import { View, StyleSheet } from "react-native";
import { Card, Text, Badge, Button, Input } from "@/components/ui";
import type { BadgeVariant } from "@/components/ui/Badge";
import { useThemeColors } from "@/context/ThemeContext";
import { spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import {
  fetchProvisioningLogs,
  triggerProvisioningEdgeFunction,
} from "@/lib/phase1/api";
import {
  deleteProvisioningWorker,
  listProvisioningWorkers,
  resendAdminInvite,
  runSchoolSetup,
  saveProvisioningWorker,
  type ProvisioningWorkerRow,
} from "@/lib/phase1/connect";
import type {
  ProvisioningJobRow,
  ProvisioningLogRow,
} from "@/lib/phase1/types";

const TOTAL_STEPS = 8;

interface JobWithApp extends ProvisioningJobRow {
  credentials_status?: "sent" | "failed" | null;
  credentials_sent_at?: string | null;
  credentials_error?: string | null;
  institution_applications?: {
    name: string;
    proposed_slug: string;
    status: string;
  } | null;
}

interface Props {
  jobs: JobWithApp[];
  onRefresh: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

const JOB_BADGE: Record<ProvisioningJobRow["status"], { label: string; variant: BadgeVariant }> = {
  queued: { label: "Queued", variant: "amber" },
  running: { label: "Running", variant: "blue" },
  waiting_project_ready: { label: "Waiting Ready", variant: "indigo" },
  completed: { label: "Completed", variant: "green" },
  failed: { label: "Failed", variant: "red" },
};

export function ProvisioningPanel({ jobs, onRefresh, onToast }: Props) {
  const colors = useThemeColors();
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  const [logsByJob, setLogsByJob] = useState<Record<string, ProvisioningLogRow[]>>({});
  const [retryingAppId, setRetryingAppId] = useState<string | null>(null);
  const [resendingAppId, setResendingAppId] = useState<string | null>(null);

  const handleResendInvite = async (job: JobWithApp) => {
    setResendingAppId(job.application_id);
    try {
      await resendAdminInvite(job.application_id);
      onToast("A new invite link is on its way. The previous link no longer works.", true);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "The invite could not be sent", false);
    } finally {
      setResendingAppId(null);
    }
  };

  const toggleLogs = async (jobId: string) => {
    if (expandedJobId === jobId) {
      setExpandedJobId(null);
      return;
    }
    setExpandedJobId(jobId);
    try {
      const logs = await fetchProvisioningLogs(jobId);
      setLogsByJob((prev) => ({ ...prev, [jobId]: logs }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load provisioning logs", false);
    }
  };

  const handleRetry = async (job: JobWithApp) => {
    setRetryingAppId(job.application_id);
    try {
      if (job.hosting_mode === "byo_verified") {
        const r = await runSchoolSetup(job.application_id);
        onToast(r.message, r.done || r.status === "continue");
        onRefresh();
        return;
      }
      await triggerProvisioningEdgeFunction({
        applicationId: job.application_id,
        hostingMode: job.hosting_mode,
      });
      onToast(
        `Retry queued for ${job.institution_applications?.proposed_slug ?? job.application_id} (adopting existing project).`,
        true,
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Retry failed", false);
    } finally {
      setRetryingAppId(null);
    }
  };

  return (
    <View style={{ gap: spacing[4] }}>
      <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[3] }]}>
        <View>
          <Text variant="heading" color="primary">
            Provisioning Pipeline & Logs
          </Text>
          <Text variant="caption" color="muted">
            Dedicated Worker jobs tracked via idempotent checkpoints & strict TLS Postgres runner telemetry.
          </Text>
        </View>
        <Button
          label="Refresh Jobs"
          variant="secondary"
          size="sm"
          iconLeft="action-refresh"
          onPress={onRefresh}
        />
      </View>

      <WorkerEndpoints onToast={onToast} />

      {jobs.length === 0 ? (
        <Card padding="lg">
          <Text variant="body" color="muted" align="center">
            No setup jobs yet. Approve an institution, open Connect database and press Run setup.
          </Text>
        </Card>
      ) : (
        jobs.map((job) => {
          const badge = JOB_BADGE[job.status] ?? { label: job.status, variant: "gray" as const };
          const logs = logsByJob[job.id] ?? [];
          const isExpanded = expandedJobId === job.id;

          return (
            <Card key={job.id} padding="md" style={{ gap: spacing[3] }}>
              <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[2] }]}>
                <View style={{ flex: 1, minWidth: 220, gap: spacing[1] }}>
                  <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
                    <Text variant="subtitle" color="primary">
                      {job.institution_applications?.name ?? job.application_id}
                    </Text>
                    <Badge label={badge.label} variant={badge.variant} />
                    <Badge label={job.hosting_mode} variant="outline" />
                  </View>
                  <Text variant="mono" color="secondary">
                    {job.institution_applications?.proposed_slug ?? "—"} · Project Ref: {job.supabase_project_ref ?? "pending"} · Attempt #{job.attempt_count}
                  </Text>
                  <Text variant="caption" color="muted">
                    Current Step: {job.current_step ?? "Queued"} · Completed ({job.completed_steps.length}/{TOTAL_STEPS}): {job.completed_steps.join(", ") || "none"}
                  </Text>
                </View>

                <View style={[layout.row, { gap: spacing[2] }]}>
                  {job.status === "completed" && (
                    <Button
                      label="Resend invite link"
                      variant="secondary"
                      size="xs"
                      loading={resendingAppId === job.application_id}
                      onPress={() => handleResendInvite(job)}
                    />
                  )}
                  {(job.status === "failed" || (job.hosting_mode === "byo_verified" && (job.status === "running" || job.status === "queued"))) && (
                    <Button
                      label={job.status === "failed" ? "Retry Safely" : "Continue setup"}
                      variant="primary"
                      size="xs"
                      iconLeft="action-refresh"
                      loading={retryingAppId === job.application_id}
                      onPress={() => handleRetry(job)}
                    />
                  )}
                  <Button
                    label={isExpanded ? "Hide Logs" : "View Logs"}
                    variant="secondary"
                    size="xs"
                    onPress={() => toggleLogs(job.id)}
                  />
                </View>
              </View>

              {job.status === "completed" && (
                <Text variant="caption" color={job.credentials_status === "failed" ? "error" : "muted"}>
                  {job.credentials_status === "sent"
                    ? "Set-password invite e-mailed to the school administrator."
                    : job.credentials_status === "failed"
                      ? `Invite e-mail failed: ${job.credentials_error ?? "unknown error"}. Use Resend invite link.`
                      : "Invite not sent yet."}
                </Text>
              )}

              {job.error_message && (
                <Text variant="caption" color="error">
                  Last failure: {job.error_message}
                </Text>
              )}

              {isExpanded && (
                <View
                  style={[
                    styles.logBox,
                    {
                      backgroundColor: colors.bg.secondary,
                      borderColor: colors.border.DEFAULT,
                    },
                  ]}
                >
                  {logs.length === 0 ? (
                    <Text variant="caption" color="muted">
                      No log entries captured yet for this job.
                    </Text>
                  ) : (
                    logs.map((l) => (
                      <View key={l.id} style={styles.logRow}>
                        <Text variant="micro" color="brand" weight="semibold">
                          [{l.step_name}]
                        </Text>
                        <Text
                          variant="caption"
                          color={l.level === "error" ? "error" : l.level === "warn" ? "warning" : "secondary"}
                          style={{ flex: 1 }}
                        >
                          {l.message}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              )}
            </Card>
          );
        })
      )}
    </View>
  );
}

/** Ordered worker endpoints: the dispatcher tries the next one when a host is down or asleep. */
function WorkerEndpoints({ onToast }: { onToast: (msg: string, ok?: boolean) => void }) {
  const colors = useThemeColors();
  const [rows, setRows] = useState<ProvisioningWorkerRow[]>([]);
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [priority, setPriority] = useState("10");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await listProvisioningWorkers());
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not load worker endpoints", false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    setBusy(true);
    try {
      await saveProvisioningWorker({
        label,
        url,
        priority: Number(priority) || 100,
        enabled: true,
        signingSecret: secret,
      });
      setLabel("");
      setUrl("");
      setSecret("");
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "The endpoint could not be saved", false);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (r: ProvisioningWorkerRow) => {
    try {
      await saveProvisioningWorker({ id: r.id, label: r.label, url: r.url, priority: r.priority, enabled: !r.enabled });
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "The endpoint could not be updated", false);
    }
  };

  const remove = async (r: ProvisioningWorkerRow) => {
    try {
      await deleteProvisioningWorker(r.id);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "The endpoint could not be removed", false);
    }
  };

  return (
    <Card padding="md" style={{ gap: spacing[3] }}>
      <Text variant="subtitle" color="primary">
        Worker endpoints
      </Text>
      <Text variant="caption" color="muted">
        Tried in priority order (lowest number first). A free host that is asleep can take about a minute to answer. The first dispatch waits for it, then falls through to the next one.
      </Text>
      {rows.map((r) => (
        <View key={r.id} style={[layout.rowBetween, { gap: spacing[2], flexWrap: "wrap" }]}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text variant="body" color="primary" weight="semibold">
              {r.priority} · {r.label}
            </Text>
            <Text variant="mono" color="secondary">
              {r.url}
              {r.has_signing_secret ? " · own signing secret" : ""}
            </Text>
          </View>
          <View style={[layout.row, { gap: spacing[2] }]}>
            <Badge label={r.enabled ? "Enabled" : "Disabled"} variant={r.enabled ? "green" : "gray"} />
            <Button label={r.enabled ? "Disable" : "Enable"} variant="secondary" size="xs" onPress={() => toggle(r)} />
            <Button label="Remove" variant="danger" size="xs" onPress={() => remove(r)} />
          </View>
        </View>
      ))}
      <View style={[styles.logBox, { backgroundColor: colors.bg.secondary, borderColor: colors.border.DEFAULT }]}>
        <Input label="Label" value={label} onChangeText={setLabel} placeholder="Render" />
        <Input label="Worker URL (https)" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} placeholder="https://gmis-worker.onrender.com" />
        <Input label="Priority" value={priority} onChangeText={setPriority} keyboardType="number-pad" />
        <Input
          label="Signing secret (optional, 24+ characters)"
          hint="Leave empty to use the default PROVISIONING_WORKER_SIGNING_SECRET. Never shown again."
          value={secret}
          onChangeText={setSecret}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        <Button label="Add endpoint" variant="primary" size="sm" disabled={!label || !url || busy} loading={busy} onPress={add} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  logBox: {
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing[2],
  },
  logRow: {
    flexDirection: "row",
    gap: spacing[2],
    alignItems: "flex-start",
  },
});
