/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Card, Text } from "@/components/ui";

/** Shown when a screen needs a database upgrade the school hasn't received yet. */
export function UpgradeNotice({ feature }: { feature: string }) {
  return (
    <Card variant="warning">
      <Text variant="label" color="primary">{feature} isn't available for this school yet.</Text>
      <Text variant="caption" color="muted">It arrives with the next GMIS database upgrade. Contact GMIS support to schedule it.</Text>
    </Card>
  );
}
