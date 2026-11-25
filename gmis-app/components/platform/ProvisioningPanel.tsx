/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { View, StyleSheet } from "react-native";
import { Card, Text, Badge, Button } from "@/components/ui";
import type { BadgeVariant } from "@/components/ui/Badge";
import { useThemeColors } from "@/context/ThemeContext";
import { spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import {
  fetchProvisioningLogs,
  triggerProvisioningEdgeFunction,
} from "@/lib/phase1/api";
import type {
  ProvisioningJobRow,
  ProvisioningLogRow,
} from "@/lib/phase1/types";

interface JobWithApp extends ProvisioningJobRow {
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

      {jobs.length === 0 ? (
        <Card padding="lg">
          <Text variant="body" color="muted" align="center">
            No provisioning jobs recorded yet. Approve an institution and trigger Provision Portal to begin.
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
                    Current Step: {job.current_step ?? "Queued"} · Completed ({job.completed_steps.length}/7): {job.completed_steps.join(", ") || "none"}
                  </Text>
                </View>

                <View style={[layout.row, { gap: spacing[2] }]}>
                  {job.status === "failed" && (
                    <Button
                      label="Retry Safely"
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
