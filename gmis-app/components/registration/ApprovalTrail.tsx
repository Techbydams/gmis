/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Vertical trail of approval steps: done, current, waiting (0014).

import { View } from "react-native";
import { Text } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { brand, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export function ApprovalTrail({ steps, current }: {
  steps: { step_no: number; label: string; decision: string | null; note: string | null; decided_at: string | null }[];
  current: number | null;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ marginTop: spacing[3], gap: spacing[2] }}>
      {steps.map((s) => {
        const done = s.decision === "approved";
        const no = s.decision === "rejected";
        const now = current === s.step_no;
        const tint = done ? colors.status.success : no ? colors.status.error : now ? brand.blue : colors.border.strong;
        return (
          <View key={s.step_no} style={[layout.row, { gap: spacing[2], alignItems: "flex-start" }]}>
            <View style={{ width: 18, height: 18, borderRadius: radius.full, borderWidth: 2, borderColor: tint,
              backgroundColor: done || no ? tint : "transparent", alignItems: "center", justifyContent: "center", marginTop: 1 }}>
              {done ? <Icon name="ui-check" size="xs" color={colors.text.inverse} /> : null}
            </View>
            <View style={layout.fill}>
              <Text variant="caption" weight={now ? "bold" : "medium"} color={now || done ? "primary" : "muted"}>
                {s.label}{now ? " · waiting" : done ? " · approved" : no ? " · declined" : ""}
              </Text>
              {s.note ? <Text variant="micro" color="muted">{s.note}</Text> : null}
              {s.decided_at ? <Text variant="micro" color="muted">{new Date(s.decided_at).toLocaleString()}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
