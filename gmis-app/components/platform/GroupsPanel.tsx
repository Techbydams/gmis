/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// GMIS — Platform console: school groups (Phase 7)
// Create groups, add live schools (one group per school), add group
// admins. Every write is an MFA-gated, audited RPC (0015) or the
// group-portal Edge Function. A new group admin's temporary password is
// shown here once and is never stored.
// ============================================================

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { Badge, Button, Card, EmptyState, Input, SelectModal, Spinner, Text } from "@/components/ui";
import { useTheme } from "@/context/ThemeContext";
import { useT } from "@/lib/i18n";
import {
  addGroupAdmin, fetchGroupAdminsAdmin, fetchGroupMembersAdmin, fetchGroupsAdmin, saveGroup,
  setGroupAdmin, setGroupMember, GroupError,
  type GroupAdminRow, type GroupMemberRow, type GroupRole, type InstitutionGroup,
} from "@/lib/groups/api";
import { supabase } from "@/lib/supabase";
import { brand, radius, spacing } from "@/theme/tokens";
import { FadeIn } from "./Motion";

interface Props {
  orgs: { id: string; name: string; slug: string; status: string }[];
  onToast: (m: string, ok?: boolean) => void;
}

const ROLES: GroupRole[] = ["owner", "analyst", "academic_lead"];

export function GroupsPanel({ orgs, onToast }: Props) {
  const { t } = useT();
  const { colors } = useTheme();
  const [groups,   setGroups]   = useState<InstitutionGroup[] | null | undefined>(undefined);
  const [selected, setSelected] = useState<InstitutionGroup | null>(null);
  const [editing,  setEditing]  = useState<InstitutionGroup | "new" | null>(null);

  const load = useCallback(async () => {
    const list = await fetchGroupsAdmin();
    setGroups(list);
    setSelected((cur) => (cur && list ? list.find((g) => g.id === cur.id) ?? null : null));
  }, []);
  useEffect(() => { load(); }, [load]);

  const fail = useCallback((e: unknown) => {
    const code = e instanceof GroupError ? e.message : "failed";
    const map: Record<string, string> = {
      mfa_required: t("platform.mfa.required"),
      school_in_other_group: t("group.admin.in_other_group"),
      slug_taken: t("group.admin.slug_taken"),
      invalid: t("group.admin.invalid"),
    };
    onToast(map[code] ?? (code !== "failed" ? code : t("platform.toast.failed")));
  }, [onToast, t]);

  if (groups === undefined) return <Spinner size="lg" />;
  if (groups === null) return <Card><EmptyState icon="mk-network" title={t("group.admin.not_installed")} /></Card>;

  return (
    <View style={styles.gap}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text variant="heading" color="primary">{t("group.admin.title")}</Text>
          <Text variant="body" color="secondary" style={styles.sub}>{t("group.admin.subtitle")}</Text>
        </View>
        <Button label={t("group.admin.new")} iconLeft="ui-add" size="sm" onPress={() => setEditing("new")} />
      </View>

      <Card padding="none">
        {groups.length === 0 ? <EmptyState icon="mk-network" title={t("group.admin.empty")} /> : groups.map((g, i) => (
          <TouchableOpacity key={g.id} onPress={() => setSelected(g)} activeOpacity={0.75}
            style={[styles.row, {
              borderBottomColor: colors.border.subtle, borderBottomWidth: i < groups.length - 1 ? 1 : 0,
              backgroundColor: selected?.id === g.id ? colors.bg.hover : "transparent",
            }]}>
            <View style={styles.flex}>
              <Text variant="label" weight="semibold" color="primary">{g.name}</Text>
              <Text variant="micro" color="muted">{g.slug}{g.country_code ? ` · ${g.country_code}` : ""} · {g.default_language.toUpperCase()}</Text>
            </View>
            <Badge label={t(g.is_active ? "group.admin.active" : "group.admin.inactive")} variant={g.is_active ? "green" : "gray"} size="xs" />
            <Button label={t("group.admin.edit")} variant="ghost" size="xs" onPress={() => setEditing(g)} />
          </TouchableOpacity>
        ))}
      </Card>

      {selected && <GroupDetail key={selected.id} group={selected} orgs={orgs} onToast={onToast} onFail={fail} />}

      <GroupEditor
        group={editing}
        onClose={() => setEditing(null)}
        onSave={async (draft) => {
          try {
            await saveGroup(draft);
            onToast(t("group.admin.saved"), true);
            setEditing(null);
            await load();
          } catch (e) { fail(e); }
        }}
      />
    </View>
  );
}

// ── One group: schools + admins ────────────────────────────
function GroupDetail({ group, orgs, onToast, onFail }: {
  group: InstitutionGroup; orgs: Props["orgs"]; onToast: Props["onToast"]; onFail: (e: unknown) => void;
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const [members, setMembers] = useState<GroupMemberRow[]>([]);
  const [admins,  setAdmins]  = useState<GroupAdminRow[]>([]);
  const [taken,   setTaken]   = useState<Set<string>>(new Set());
  const [pick,    setPick]    = useState("");
  const [adding,  setAdding]  = useState(false);
  const [busy,    setBusy]    = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, a, all] = await Promise.all([
        fetchGroupMembersAdmin(group.id),
        fetchGroupAdminsAdmin(group.id),
        supabase.from("institution_group_members").select("org_id"),
      ]);
      setMembers(m); setAdmins(a);
      setTaken(new Set(((all.data ?? []) as { org_id: string }[]).map((r) => r.org_id)));
    } catch (e) { onFail(e); }
  }, [group.id, onFail]);
  useEffect(() => { load(); }, [load]);

  const available = useMemo(
    () => orgs.filter((o) => o.status === "approved" && !taken.has(o.id)).map((o) => ({ label: `${o.name} (${o.slug})`, value: o.id })),
    [orgs, taken],
  );

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await load(); } catch (e) { onFail(e); } finally { setBusy(false); }
  };

  return (
    <FadeIn style={styles.gap}>
      <Card>
        <Text variant="label" weight="semibold" color="primary">{t("group.admin.members")} · {group.name}</Text>
        {members.map((m) => (
          <View key={m.org_id} style={[styles.line, { borderBottomColor: colors.border.subtle }]}>
            <View style={styles.flex}>
              <Text variant="caption" weight="semibold" color="primary">{m.name}</Text>
              <Text variant="micro" color="muted">{m.slug}{m.currency_code ? ` · ${m.currency_code}` : ""}</Text>
            </View>
            {m.role === "flagship" && <Badge label={t("group.flagship")} variant="gold" size="xs" />}
            <Button size="xs" variant="ghost" disabled={busy}
              label={t(m.role === "flagship" ? "group.admin.make_member" : "group.admin.make_flagship")}
              onPress={() => run(() => setGroupMember(group.id, m.org_id, { role: m.role === "flagship" ? "member" : "flagship" }))} />
            <Button size="xs" variant="danger" disabled={busy} label={t("group.admin.remove")}
              onPress={() => run(() => setGroupMember(group.id, m.org_id, { remove: true }))} />
          </View>
        ))}
        <View style={styles.addRow}>
          <View style={styles.flex}>
            {available.length === 0
              ? <Text variant="caption" color="muted">{t("group.admin.no_schools_left")}</Text>
              : <SelectModal placeholder={t("group.admin.pick_school")} value={pick} options={available} onChange={setPick} />}
          </View>
          <Button size="sm" label={t("group.admin.add_school")} iconLeft="ui-add" disabled={!pick || busy}
            onPress={() => run(async () => { await setGroupMember(group.id, pick); setPick(""); })} />
        </View>
      </Card>

      <Card>
        <View style={styles.headRow}>
          <Text variant="label" weight="semibold" color="primary" style={styles.flex}>{t("group.admin.admins")}</Text>
          <Button size="sm" label={t("group.admin.add_admin")} iconLeft="mk-person-add" onPress={() => setAdding(true)} />
        </View>
        {admins.map((a) => (
          <View key={a.id} style={[styles.line, { borderBottomColor: colors.border.subtle }]}>
            <View style={styles.flex}>
              <Text variant="caption" weight="semibold" color="primary">{a.full_name || a.email}</Text>
              <Text variant="micro" color="muted">{a.email} · {t(`group.admin.role.${a.role}`)}</Text>
            </View>
            <Badge label={t(a.is_active ? "group.admin.active" : "group.admin.inactive")} variant={a.is_active ? "green" : "gray"} size="xs" />
            <Button size="xs" variant="ghost" disabled={busy}
              label={t(a.is_active ? "group.admin.deactivate" : "group.admin.activate")}
              onPress={() => run(() => setGroupAdmin(a.id, { is_active: !a.is_active }))} />
            <Button size="xs" variant="danger" disabled={busy} label={t("group.admin.remove")}
              onPress={() => run(() => setGroupAdmin(a.id, { remove: true }))} />
          </View>
        ))}
      </Card>

      <AddAdminDialog visible={adding} groupId={group.id} onClose={() => { setAdding(false); load(); }}
        onFail={onFail} onToast={onToast} />
    </FadeIn>
  );
}

// ── Dialogs ────────────────────────────────────────────────
function Dialog({ children, onClose, busy }: { children: ReactNode; onClose: () => void; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, styles.wrap]}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg.overlay }]} onPress={busy ? undefined : onClose} />
        <FadeIn style={[styles.dialog, { backgroundColor: colors.bg.elevated, borderColor: colors.border.DEFAULT }]}>{children}</FadeIn>
      </View>
    </Modal>
  );
}

type GroupDraft = Parameters<typeof saveGroup>[0];

function GroupEditor({ group, onClose, onSave }: {
  group: InstitutionGroup | "new" | null; onClose: () => void; onSave: (d: GroupDraft) => Promise<void>;
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [country, setCountry] = useState("");
  const [lang, setLang] = useState<"en" | "fr">("en");
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!group) return;
    const g = group === "new" ? null : group;
    setName(g?.name ?? ""); setSlug(g?.slug ?? ""); setCountry(g?.country_code ?? "");
    setLang(g?.default_language === "fr" ? "fr" : "en"); setActive(g?.is_active ?? true); setErr(""); setBusy(false);
  }, [group]);

  if (!group) return null;

  const save = async () => {
    const s = slug.trim().toLowerCase();
    const c = country.trim().toUpperCase();
    if (name.trim().length < 2 || !/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/.test(s) || (c && !/^[A-Z]{2}$/.test(c))) {
      setErr(t("group.admin.invalid")); return;
    }
    setBusy(true);
    try {
      await onSave({ ...(group !== "new" ? { id: group.id } : {}), name: name.trim(), slug: s, country_code: c || null, default_language: lang, is_active: active });
    } finally { setBusy(false); }
  };

  return (
    <Dialog onClose={onClose} busy={busy}>
      <Text variant="title" color="primary">{t(group === "new" ? "group.admin.new" : "group.admin.edit")}</Text>
      <Input label={t("group.admin.name")} value={name} onChangeText={setName} />
      <Input label={t("group.admin.slug")} value={slug} onChangeText={setSlug} autoCapitalize="none" />
      <Input label={t("group.admin.country")} value={country} onChangeText={setCountry} autoCapitalize="characters" maxLength={2} />
      <Text variant="label" color="secondary" weight="semibold">{t("group.admin.language")}</Text>
      <View style={styles.chips}>
        {(["en", "fr"] as const).map((l) => (
          <TouchableOpacity key={l} onPress={() => setLang(l)} activeOpacity={0.75}
            style={[styles.chip, { backgroundColor: l === lang ? brand.blue : colors.bg.card, borderColor: l === lang ? brand.blue : colors.border.DEFAULT }]}>
            <Text variant="caption" weight="semibold" color={l === lang ? "white" : "secondary"}>{l === "en" ? "English" : "Français"}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity onPress={() => setActive((v) => !v)} activeOpacity={0.8} style={styles.activeRow}>
        <Badge label={t(active ? "group.admin.active" : "group.admin.inactive")} variant={active ? "green" : "gray"} size="sm" dot />
      </TouchableOpacity>
      {!!err && <Text variant="caption" color="error">{err}</Text>}
      <View style={styles.actions}>
        <Button label={t("common.cancel")} variant="ghost" onPress={onClose} disabled={busy} style={styles.flex} full />
        <Button label={t("common.save")} loading={busy} onPress={save} style={styles.flex} full />
      </View>
    </Dialog>
  );
}

function AddAdminDialog({ visible, groupId, onClose, onFail, onToast }: {
  visible: boolean; groupId: string; onClose: () => void; onFail: (e: unknown) => void; onToast: Props["onToast"];
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const [email, setEmail] = useState("");
  const [name,  setName]  = useState("");
  const [role,  setRole]  = useState<GroupRole>("analyst");
  const [busy,  setBusy]  = useState(false);
  const [result, setResult] = useState<{ newAccount: boolean; temporaryPassword: string | null } | null>(null);

  useEffect(() => { if (visible) { setEmail(""); setName(""); setRole("analyst"); setResult(null); setBusy(false); } }, [visible]);
  if (!visible) return null;

  const submit = async () => {
    setBusy(true);
    try {
      const r = await addGroupAdmin({ groupId, email: email.trim(), fullName: name.trim() || undefined, role });
      setResult(r);
    } catch (e) { onFail(e); } finally { setBusy(false); }
  };

  const copy = async () => {
    if (Platform.OS === "web" && result?.temporaryPassword && typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(result.temporaryPassword).catch(() => {});
      onToast(t("common.copied"), true);
    }
  };

  // Closing clears the password from memory; it is never shown again.
  const close = () => { setResult(null); onClose(); };

  return (
    <Dialog onClose={close} busy={busy}>
      <Text variant="title" color="primary">{t("group.admin.add_admin")}</Text>
      {result ? (
        <>
          {result.temporaryPassword ? (
            <>
              <Text variant="label" color="secondary" weight="semibold">{t("group.admin.temp_password")}</Text>
              <View style={[styles.secretBox, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
                <Text variant="mono" color="primary" selectable style={styles.flex}>{result.temporaryPassword}</Text>
                {Platform.OS === "web" && <Button size="xs" variant="ghost" label={t("group.admin.copy")} iconLeft="action-copy" onPress={copy} />}
              </View>
              <Text variant="caption" color="muted">{t("group.admin.temp_password_note")}</Text>
            </>
          ) : (
            <Text variant="body" color="secondary">{t("group.admin.linked")}</Text>
          )}
          <Button label={t("group.admin.done")} onPress={close} full />
        </>
      ) : (
        <>
          <Input label={t("group.admin.admin_email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
          <Input label={t("group.admin.admin_name")} value={name} onChangeText={setName} />
          <Text variant="label" color="secondary" weight="semibold">{t("group.admin.role")}</Text>
          <View style={styles.chips}>
            {ROLES.map((r) => (
              <TouchableOpacity key={r} onPress={() => setRole(r)} activeOpacity={0.75}
                style={[styles.chip, { backgroundColor: r === role ? brand.blue : colors.bg.card, borderColor: r === role ? brand.blue : colors.border.DEFAULT }]}>
                <Text variant="caption" weight="semibold" color={r === role ? "white" : "secondary"}>{t(`group.admin.role.${r}`)}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.actions}>
            <Button label={t("common.cancel")} variant="ghost" onPress={close} disabled={busy} style={styles.flex} full />
            <Button label={t("group.admin.add_admin")} loading={busy} disabled={!email.trim()} onPress={submit} style={styles.flex} full />
          </View>
        </>
      )}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  flex:      { flex: 1 },
  gap:       { gap: spacing[4] },
  head:      { flexDirection: "row", alignItems: "flex-end", gap: spacing[3], flexWrap: "wrap" },
  headRow:   { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  sub:       { marginTop: spacing[1] },
  row:       { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  line:      { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingVertical: spacing[3], borderBottomWidth: 1, flexWrap: "wrap" },
  addRow:    { flexDirection: "row", alignItems: "center", gap: spacing[3], marginTop: spacing[3] },
  wrap:      { alignItems: "center", justifyContent: "center", padding: spacing[5] },
  dialog:    { width: "100%", maxWidth: 520, maxHeight: "92%", borderRadius: radius["2xl"], borderWidth: 1, padding: spacing[6], gap: spacing[2] },
  chips:     { flexDirection: "row", flexWrap: "wrap", gap: spacing[2], marginBottom: spacing[2] },
  chip:      { paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radius.full, borderWidth: 1 },
  activeRow: { alignSelf: "flex-start", paddingVertical: spacing[1] },
  actions:   { flexDirection: "row", gap: spacing[3], marginTop: spacing[2] },
  secretBox: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[3], borderRadius: radius.lg, borderWidth: 1 },
});
