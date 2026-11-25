/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { View, TouchableOpacity, StyleSheet } from "react-native";
import { Card, Text, Badge, Button, Input } from "@/components/ui";
import { useThemeColors } from "@/context/ThemeContext";
import { spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { upsertCategoryAdmin } from "@/lib/phase1/api";
import type { InstitutionCategory } from "@/lib/phase1/types";

interface Props {
  adminId: string | null;
  categories: InstitutionCategory[];
  onRefresh: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

export function CategoriesPanel({ adminId, categories, onRefresh, onToast }: Props) {
  const colors = useThemeColors();
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [descInput, setDescInput] = useState("");
  const [stagesInput, setStagesInput] = useState("nursery,primary");
  const [multiStage, setMultiStage] = useState(true);

  const toggleActive = async (cat: InstitutionCategory) => {
    try {
      await upsertCategoryAdmin(adminId, {
        key: cat.key,
        label: cat.label,
        is_active: !cat.is_active,
      });
      onToast(`${cat.label} ${cat.is_active ? "disabled" : "enabled"}.`, true);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to update category", false);
    }
  };

  const handleSaveNew = async () => {
    const cleanKey = keyInput.toLowerCase().trim().replace(/[^a-z0-9_]/g, "_");
    if (!cleanKey || !labelInput.trim()) {
      onToast("Category key and label are required.", false);
      return;
    }

    const defaultStages = stagesInput
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    setSaving(true);
    try {
      await upsertCategoryAdmin(adminId, {
        key: cleanKey,
        label: labelInput.trim(),
        description: descInput.trim() || null,
        supports_multi_stage: multiStage,
        default_stages: defaultStages.length > 0 ? defaultStages : ["custom"],
        is_active: true,
        sort_order: categories.length + 1,
      });
      setCreating(false);
      setKeyInput("");
      setLabelInput("");
      setDescInput("");
      onToast(`Category '${cleanKey}' saved cleanly.`, true);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save category", false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: spacing[4] }}>
      <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[3] }]}>
        <View>
          <Text variant="heading" color="primary">
            Institution Categories
          </Text>
          <Text variant="caption" color="muted">
            Configure global institution classifications, multi-stage support, and required compliance documents.
          </Text>
        </View>
        <Button
          label={creating ? "Close Form" : "New Category"}
          variant="primary"
          size="sm"
          iconLeft="action-add"
          onPress={() => setCreating((v) => !v)}
        />
      </View>

      {creating && (
        <Card padding="md" style={{ gap: spacing[3] }}>
          <Text variant="subtitle" color="primary">
            Add Institution Category
          </Text>
          <Input
            label="Category Key"
            placeholder="e.g. international_ib"
            value={keyInput}
            onChangeText={setKeyInput}
            autoCapitalize="none"
          />
          <Input
            label="Display Label"
            placeholder="e.g. International Baccalaureate World School"
            value={labelInput}
            onChangeText={setLabelInput}
          />
          <Input
            label="Description"
            placeholder="Who this category applies to..."
            value={descInput}
            onChangeText={setDescInput}
          />
          <Input
            label="Default Stages (comma-separated)"
            placeholder="nursery,primary,junior_secondary,senior_secondary"
            value={stagesInput}
            onChangeText={setStagesInput}
            autoCapitalize="none"
          />
          <TouchableOpacity
            onPress={() => setMultiStage((v) => !v)}
            style={[
              styles.toggleBox,
              { backgroundColor: colors.bg.secondary, borderColor: colors.border.DEFAULT },
            ]}
          >
            <Text variant="label" color="primary">
              Supports Multiple Educational Stages in One Tenant: {multiStage ? "YES" : "NO"}
            </Text>
          </TouchableOpacity>
          <Button
            label="Save Category"
            variant="primary"
            size="sm"
            loading={saving}
            onPress={handleSaveNew}
          />
        </Card>
      )}

      {categories.map((cat) => (
        <Card key={cat.id} padding="md" style={{ gap: spacing[2] }}>
          <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[2] }]}>
            <View style={{ flex: 1, minWidth: 220, gap: spacing[1] }}>
              <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
                <Text variant="subtitle" color="primary">
                  {cat.label}
                </Text>
                <Badge label={cat.key} variant="outline" size="xs" />
                <Badge
                  label={cat.supports_multi_stage ? "Multi-Stage" : "Single-Stage"}
                  variant={cat.supports_multi_stage ? "brand" : "gray"}
                  size="xs"
                />
                <Badge
                  label={cat.is_active ? "Active" : "Disabled"}
                  variant={cat.is_active ? "green" : "red"}
                  size="xs"
                />
              </View>
              {cat.description && (
                <Text variant="caption" color="secondary">
                  {cat.description}
                </Text>
              )}
              <Text variant="micro" color="muted">
                Default stages: {(cat.default_stages ?? []).join(", ")} · Docs required: {(cat.required_doc_types ?? []).length}
              </Text>
            </View>

            <Button
              label={cat.is_active ? "Disable" : "Enable"}
              variant={cat.is_active ? "secondary" : "success"}
              size="xs"
              onPress={() => toggleActive(cat)}
            />
          </View>
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  toggleBox: {
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
