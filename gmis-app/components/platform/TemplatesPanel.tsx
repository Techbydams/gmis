/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { View } from "react-native";
import { Card, Text, Badge, Button, Input } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { upsertTemplateAdmin } from "@/lib/phase1/api";
import type { AcademicStructureTemplate } from "@/lib/phase1/types";

interface Props {
  adminId: string | null;
  templates: AcademicStructureTemplate[];
  onRefresh: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

export function TemplatesPanel({ adminId, templates, onRefresh, onToast }: Props) {
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [countryCode, setCountryCode] = useState("NG");
  const [currencyCode, setCurrencyCode] = useState("NGN");
  const [timezone, setTimezone] = useState("Africa/Lagos");
  const [locale, setLocale] = useState("en-NG");

  const toggleActive = async (tpl: AcademicStructureTemplate) => {
    try {
      await upsertTemplateAdmin(adminId, {
        key: tpl.key,
        name: tpl.name,
        country_code: tpl.country_code,
        is_active: !tpl.is_active,
      });
      onToast(`${tpl.name} ${tpl.is_active ? "archived" : "activated"}.`, true);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to update template", false);
    }
  };

  const handleSaveNew = async () => {
    const cleanKey = keyInput.toLowerCase().trim().replace(/[^a-z0-9-]/g, "-");
    if (!cleanKey || !nameInput.trim()) {
      onToast("Template key and name are required.", false);
      return;
    }

    setSaving(true);
    try {
      const upperCurrency = currencyCode.trim().toUpperCase().slice(0, 3) || "USD";
      await upsertTemplateAdmin(adminId, {
        key: cleanKey,
        name: nameInput.trim(),
        country_code: countryCode.trim().toUpperCase().slice(0, 2) || "NG",
        default_currency: upperCurrency,
        currency_minor_units: upperCurrency === "XOF" ? 0 : 2,
        default_locale: locale.trim() || "en-US",
        default_timezone: timezone.trim() || "UTC",
        default_language: locale.startsWith("fr") ? "fr" : "en",
        date_format: "DD/MM/YYYY",
        is_active: true,
        sort_order: templates.length + 1,
      });
      setCreating(false);
      setKeyInput("");
      setNameInput("");
      onToast(`Template '${cleanKey}' created.`, true);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save template", false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: spacing[4] }}>
      <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[3] }]}>
        <View>
          <Text variant="heading" color="primary">
            Academic Structure Templates
          </Text>
          <Text variant="caption" color="muted">
            Country & sector blueprints seeded during tenant provisioning (currencies, timezones, grading scales, term structures).
          </Text>
        </View>
        <Button
          label={creating ? "Close Form" : "New Template"}
          variant="primary"
          size="sm"
          iconLeft="action-add"
          onPress={() => setCreating((v) => !v)}
        />
      </View>

      {creating && (
        <Card padding="md" style={{ gap: spacing[3] }}>
          <Text variant="subtitle" color="primary">
            Create Country / Sector Blueprint
          </Text>
          <Input
            label="Template Key"
            placeholder="e.g. gh-shs-waec"
            value={keyInput}
            onChangeText={setKeyInput}
            autoCapitalize="none"
          />
          <Input
            label="Template Name"
            placeholder="e.g. Ghanaian Senior High School (WASSCE)"
            value={nameInput}
            onChangeText={setNameInput}
          />
          <View style={[layout.row, { gap: spacing[2] }]}>
            <Input
              label="Country (ISO2)"
              value={countryCode}
              onChangeText={setCountryCode}
              containerStyle={layout.fill}
            />
            <Input
              label="Currency (ISO3)"
              value={currencyCode}
              onChangeText={setCurrencyCode}
              containerStyle={layout.fill}
            />
          </View>
          <View style={[layout.row, { gap: spacing[2] }]}>
            <Input
              label="Default Locale"
              value={locale}
              onChangeText={setLocale}
              containerStyle={layout.fill}
            />
            <Input
              label="Default Timezone"
              value={timezone}
              onChangeText={setTimezone}
              containerStyle={layout.fill}
            />
          </View>
          <Button
            label="Save Template"
            variant="primary"
            size="sm"
            loading={saving}
            onPress={handleSaveNew}
          />
        </Card>
      )}

      {templates.map((tpl) => (
        <Card key={tpl.id} padding="md" style={{ gap: spacing[2] }}>
          <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[2] }]}>
            <View style={{ flex: 1, minWidth: 240, gap: spacing[1] }}>
              <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
                <Text variant="subtitle" color="primary">
                  {tpl.name}
                </Text>
                <Badge label={tpl.country_code} variant="blue" size="xs" />
                <Badge
                  label={`${tpl.default_currency} (${tpl.currency_minor_units}dp)`}
                  variant="outline"
                  size="xs"
                />
                <Badge
                  label={tpl.is_active ? "Active" : "Archived"}
                  variant={tpl.is_active ? "green" : "red"}
                  size="xs"
                />
              </View>
              {tpl.description && (
                <Text variant="caption" color="secondary">
                  {tpl.description}
                </Text>
              )}
              <Text variant="micro" color="muted">
                Locale {tpl.default_locale} · TZ {tpl.default_timezone} · Periods ({(tpl.periods_seed ?? []).length}) · Grading bands ({(tpl.grading_seed ?? []).length})
              </Text>
            </View>

            <Button
              label={tpl.is_active ? "Archive" : "Activate"}
              variant={tpl.is_active ? "secondary" : "success"}
              size="xs"
              onPress={() => toggleActive(tpl)}
            />
          </View>
        </Card>
      ))}
    </View>
  );
}
