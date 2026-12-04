// ============================================================
// GMIS — Platform admin guard
// Routes: /console/login, /console/dashboard
// Only reachable from gmis.app (no school subdomain). Every route
// except /console/login needs an active platform_admins row.
// RLS on the master DB is the real enforcement; this guard keeps
// the UI honest and redirects early.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState } from "react";
import { Slot, useRouter, useSegments } from "expo-router";
import { View, Platform } from "react-native";
import { Spinner } from "@/components/ui";
import { AuthBackdrop } from "@/components/auth/AuthBackdrop";
import { useTheme } from "@/context/ThemeContext";
import { getTenantSlug } from "@/lib/helpers";
import { supabase } from "@/lib/supabase";
import { fetchActivePlatformAdmin } from "@/lib/phase1/api";
import { PLATFORM_LOGIN } from "@/lib/phase1/routes";
import { layout } from "@/styles/shared";

export default function PlatformLayout() {
  const router     = useRouter();
  const segments   = useSegments() as string[];
  const { colors } = useTheme();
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
        const hostname    = window.location.hostname;
        const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1";
        if (!isLocalhost && getTenantSlug()) {
          deny("/(tenant)/login");
          return;
        }
      }

      if (isLoginRoute) {
        if (mounted) { setAllowed(true); setChecking(false); }
        return;
      }

      try {
        const admin = await fetchActivePlatformAdmin();
        if (!admin) {
          await supabase.auth.signOut();
          deny(PLATFORM_LOGIN);
          return;
        }
        // Password alone is not enough: the session must have passed the
        // authenticator step (aal2). The login screen resumes at that step.
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aal?.currentLevel !== "aal2") {
          deny(PLATFORM_LOGIN);
          return;
        }
        if (mounted) { setAllowed(true); setChecking(false); }
      } catch {
        deny(PLATFORM_LOGIN);
      }
    }

    setChecking(true);
    verifyAccess();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isLoginRoute && !session?.user) deny(PLATFORM_LOGIN);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [isLoginRoute, router]);

  if (checking || (!isLoginRoute && !allowed)) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary }]}>
        <AuthBackdrop />
        <Spinner size="lg" label="Verifying platform access..." />
      </View>
    );
  }

  return <Slot />;
}
