/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { View } from "react-native";
import { Card, Text, Badge, Button } from "@/components/ui";
import type { BadgeVariant } from "@/components/ui/Badge";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { runLiveTenantHealthProbe } from "@/lib/phase1/api";
import type { SafeOrgProjection, TenantHealthCheckRow } from "@/lib/phase1/types";

interface Props {
  adminId: string | null;
  orgs: SafeOrgProjection[];
  healthChecks: TenantHealthCheckRow[];
  onRefresh: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

const HEALTH_BADGE: Record<string, { label: string; variant: BadgeVariant }> = {
  healthy: { label: "Healthy", variant: "green" },
  degraded: { label: "Degraded", variant: "amber" },
  unreachable: { label: "Unreachable", variant: "red" },
  unknown: { label: "Unchecked", variant: "gray" },
};

export function TenantHealthPanel({
  adminId,
  orgs,
  healthChecks,
  onRefresh,
  onToast,
}: Props) {
  const [probingId, setProbingId] = useState<string | null>(null);

  const runProbe = async (org: SafeOrgProjection) => {
    setProbingId(org.id);
    try {
      const res = await runLiveTenantHealthProbe(adminId, org);
      onToast(
        `${org.name}: ${res.status} (${res.latency_ms ?? 0}ms)`,
        res.status === "healthy",
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Health probe failed", false);
    } finally {
      setProbingId(null);
    }
  };

  return (
    <View style={{ gap: spacing[4] }}>
      <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[3] }]}>
        <View>
          <Text variant="heading" color="primary">
            Tenant Health & Schema Sync
          </Text>
          <Text variant="caption" color="muted">
            Monitor provisioned Supabase endpoints, hosting modes, schema versions, and response latency across active tenants.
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

      {orgs.map((org) => {
        const badge = HEALTH_BADGE[org.last_health_status || "unknown"] ?? HEALTH_BADGE.unknown;
        const latestLog = healthChecks.find((h) => h.org_id === org.id);

        return (
          <Card key={org.id} padding="md" style={{ gap: spacing[2] }}>
            <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[2] }]}>
              <View style={{ flex: 1, minWidth: 220, gap: spacing[1] }}>
                <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
                  <Text variant="subtitle" color="primary">
                    {org.name}
                  </Text>
                  <Badge label={badge.label} variant={badge.variant} />
                  <Badge label={org.hosting_mode || "managed_create"} variant="outline" size="xs" />
                </View>
                <Text variant="mono" color="secondary">
                  {org.slug}.gmis.app · Schema: {org.schema_version || "1.0.0"} · {org.country_code || "NG"}/{org.currency_code || "NGN"}
                </Text>
                <Text variant="caption" color="muted">
                  Last check: {org.last_health_check_at ? new Date(org.last_health_check_at).toLocaleString() : "Never"}
                  {latestLog?.latency_ms != null ? ` · ${latestLog.latency_ms}ms` : ""}
                  {latestLog?.error ? ` · ${latestLog.error}` : ""}
                </Text>
              </View>

              <Button
                label="Ping Now"
                variant="secondary"
                size="xs"
                iconLeft="action-refresh"
                loading={probingId === org.id}
                onPress={() => runProbe(org)}
              />
            </View>
          </Card>
        );
      })}
    </View>
  );
}
