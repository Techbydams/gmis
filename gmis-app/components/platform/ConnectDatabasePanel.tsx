/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useCallback, useEffect, useState } from "react";
import { View, StyleSheet } from "react-native";
import { Text, Badge, Button, Input } from "@/components/ui";
import { useThemeColors } from "@/context/ThemeContext";
import { radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import {
  clearSchoolConnection,
  getSchoolConnectionStatus,
  projectRefFromUrl,
  runSchoolSetup,
  saveSchoolConnection,
  testSchoolConnection,
  type ConnectionCheck,
  type SchoolConnectionStatus,
} from "@/lib/phase1/connect";

interface Props {
  applicationId: string;
  schoolName: string;
  onRefresh: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

const CHECK_LABEL: Record<ConnectionCheck["name"], string> = {
  project_url: "Project URL",
  anon_key: "Anon key",
  service_role_key: "Service-role key",
  database: "Database",
};

/**
 * "Connect database" for an approved school. Keys are write-only: after saving
 * they are cleared from the form and the console only ever shows the project
 * ref, the database host and the last test result.
 */
export function ConnectDatabasePanel({ applicationId, schoolName, onRefresh, onToast }: Props) {
  const colors = useThemeColors();
  const [status, setStatus] = useState<SchoolConnectionStatus | null>(null);
  const [url, setUrl] = useState("");
  const [ref, setRef] = useState("");
  const [anon, setAnon] = useState("");
  const [service, setService] = useState("");
  const [dbUrl, setDbUrl] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | "run" | "clear" | null>(null);
  const [checks, setChecks] = useState<ConnectionCheck[]>([]);
  const [needsContinue, setNeedsContinue] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await getSchoolConnectionStatus(applicationId);
      setStatus(s);
      setChecks(s.checks);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not load the connection status", false);
    }
  }, [applicationId, onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const onUrlChange = (v: string) => {
    setUrl(v);
    const derived = projectRefFromUrl(v);
    if (derived) setRef(derived);
  };

  const formComplete = Boolean(url && ref && anon && service && dbUrl);

  const save = async () => {
    setBusy("save");
    try {
      await saveSchoolConnection({
        applicationId,
        supabaseUrl: url,
        projectRef: ref,
        anonKey: anon,
        serviceRoleKey: service,
        dbUrl,
      });
      setAnon("");
      setService("");
      setDbUrl("");
      onToast("Connection saved. Run Test connection next.", true);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "The connection could not be saved", false);
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await testSchoolConnection(applicationId);
      setChecks(r.checks);
      onToast(r.ok ? "All checks passed." : "Some checks failed. See the list below.", r.ok);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "The test could not be completed", false);
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    setBusy("run");
    try {
      const res = await runSchoolSetup(applicationId);
      setNeedsContinue(!res.done);
      onToast(
        res.done ? `${schoolName} is set up. The invite e-mail is on its way.` : res.message,
        res.done || res.status === "continue",
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Setup could not be started", false);
    } finally {
      setBusy(null);
    }
  };

  const clear = async () => {
    setBusy("clear");
    try {
      await clearSchoolConnection(applicationId);
      setChecks([]);
      onToast("Saved connection removed.", true);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "The connection could not be removed", false);
    } finally {
      setBusy(null);
    }
  };

  const passed = status?.lastTestOk === true;

  return (
    <View style={[styles.box, { backgroundColor: colors.bg.secondary, borderColor: colors.border.DEFAULT }]}>
      <View style={[layout.rowBetween, { flexWrap: "wrap", gap: spacing[2] }]}>
        <View style={{ flex: 1, minWidth: 220, gap: spacing[1] }}>
          <Text variant="subtitle" color="primary">
            Connect database
          </Text>
          <Text variant="caption" color="muted">
            Use the school's own Supabase project (free plan works). Keys are stored on the server only and are never shown again.
          </Text>
        </View>
        {status?.hasConnection ? (
          <Badge
            label={passed ? "Connected · test passed" : status.lastTestOk === false ? "Test failed" : "Saved · not tested"}
            variant={passed ? "green" : status.lastTestOk === false ? "red" : "amber"}
          />
        ) : (
          <Badge label="Not connected" variant="gray" />
        )}
      </View>

      {status?.hasConnection && (
        <Text variant="mono" color="secondary">
          Project {status.projectRef} · database host {status.dbHost ?? "unknown"}
        </Text>
      )}

      <Input
        label="Project URL"
        placeholder="https://abcdefghij.supabase.co"
        value={url}
        onChangeText={onUrlChange}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Input
        label="Project ref"
        hint="Filled in from the URL."
        value={ref}
        onChangeText={setRef}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Input
        label="Anon (public) key"
        value={anon}
        onChangeText={setAnon}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      <Input
        label="Service-role key"
        hint="Supabase → Project Settings → API. Keep it secret."
        value={service}
        onChangeText={setService}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      <Input
        label="Database connection string (Session pooler, port 5432)"
        hint="Supabase → Connect → Session pooler. Replace [YOUR-PASSWORD] with the database password."
        value={dbUrl}
        onChangeText={setDbUrl}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />

      <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2] }]}>
        <Button
          label={status?.hasConnection ? "Replace saved details" : "Save connection"}
          variant="primary"
          size="sm"
          iconLeft="action-save"
          disabled={!formComplete || busy !== null}
          loading={busy === "save"}
          onPress={save}
        />
        <Button
          label="Test connection"
          variant="secondary"
          size="sm"
          iconLeft="action-refresh"
          disabled={!status?.hasConnection || busy !== null}
          loading={busy === "test"}
          onPress={test}
        />
        <Button
          label={needsContinue ? "Continue setup" : "Run setup"}
          variant="success"
          size="sm"
          iconLeft="status-success"
          disabled={!passed || busy !== null}
          loading={busy === "run"}
          onPress={run}
        />
        {status?.hasConnection && (
          <Button
            label="Remove"
            variant="danger"
            size="sm"
            disabled={busy !== null}
            loading={busy === "clear"}
            onPress={clear}
          />
        )}
      </View>

      {checks.length > 0 && (
        <View style={{ gap: spacing[1] }}>
          {checks.map((c) => (
            <View key={c.name} style={[layout.row, { gap: spacing[2], alignItems: "flex-start" }]}>
              <Badge label={c.ok ? "Pass" : "Fail"} variant={c.ok ? "green" : "red"} />
              <Text variant="caption" color={c.ok ? "secondary" : "error"} style={{ flex: 1 }}>
                {CHECK_LABEL[c.name]}: {c.message}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    padding: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing[3],
  },
});
