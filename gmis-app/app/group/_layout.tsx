/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// GMIS — Group portal guard (Phase 7)
// Routes: /group/login, /group/dashboard. gmis.app only, never a
// school subdomain. Every route except /group/login needs an active
// group_admins row, a changed temporary password and an aal2 session.
// RLS (0015) and the group-portal Edge Function are the real
// enforcement; this keeps the UI honest.
// ============================================================

import { useEffect, useState } from "react";
import { Slot, useRouter, useSegments } from "expo-router";
import { Platform, View } from "react-native";
import { Spinner } from "@/components/ui";
import { AuthBackdrop } from "@/components/auth/AuthBackdrop";
import { useTheme } from "@/context/ThemeContext";
import { getTenantSlug } from "@/lib/helpers";
import { supabase } from "@/lib/supabase";
import { fetchMyGroupMemberships } from "@/lib/groups/api";
import { GROUP_LOGIN } from "@/lib/groups/routes";
import { useT } from "@/lib/i18n";
import { layout } from "@/styles/shared";

export default function GroupLayout() {
  const router     = useRouter();
  const segments   = useSegments() as string[];
  const { colors } = useTheme();
  const { t }      = useT();
  const [checking, setChecking] = useState(true);
  const [allowed,  setAllowed]  = useState(false);

  const isLoginRoute = segments[segments.length - 1] === "login";

  useEffect(() => {
    let mounted = true;
    const deny = (to: string) => {
      if (mounted) { setAllowed(false); setChecking(false); }
      router.replace(to as any);
    };

    async function verifyAccess() {
      if (Platform.OS === "web") {
        const host = window.location.hostname;
        const local = host === "localhost" || host === "127.0.0.1";
        if (!local && getTenantSlug()) { deny("/(tenant)/login"); return; }
      }
      if (isLoginRoute) {
        if (mounted) { setAllowed(true); setChecking(false); }
        return;
      }
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) { deny(GROUP_LOGIN); return; }
        const memberships = await fetchMyGroupMemberships();
        if (memberships.length === 0) { deny(GROUP_LOGIN); return; }
        // The login screen resumes at the right step (new password, authenticator).
        if (user.user_metadata?.must_change_password) { deny(GROUP_LOGIN); return; }
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aal?.currentLevel !== "aal2") { deny(GROUP_LOGIN); return; }
        if (mounted) { setAllowed(true); setChecking(false); }
      } catch {
        deny(GROUP_LOGIN);
      }
    }

    setChecking(true);
    verifyAccess();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isLoginRoute && !session?.user) deny(GROUP_LOGIN);
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [isLoginRoute, router]);

  if (checking || (!isLoginRoute && !allowed)) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary }]}>
        <AuthBackdrop />
        <Spinner size="lg" label={t("group.portal_title")} />
      </View>
    );
  }
  return <Slot />;
}
