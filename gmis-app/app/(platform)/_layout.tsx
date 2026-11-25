/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState } from "react";
import { Slot, useRouter, useSegments } from "expo-router";
import { View, Platform } from "react-native";
import { Spinner } from "@/components/ui";
import { useTheme } from "@/context/ThemeContext";
import { getTenantSlug } from "@/lib/helpers";
import { supabase } from "@/lib/supabase";
import { layout } from "@/styles/shared";

// Platform admin is ONLY accessible from gmis.app (no subdomain)
// AND protected routes require an active platform_admins session.
export default function PlatformLayout() {
  const router     = useRouter();
  const segments   = useSegments();
  const { colors } = useTheme();
  const [checking, setChecking] = useState(true);
  const [allowed,  setAllowed]  = useState(false);

  const isLoginRoute = (segments as string[])[1] === "login";

  useEffect(() => {
    let mounted = true;

    async function verifyAccess() {
      if (Platform.OS === "web") {
        const hostname    = window.location.hostname;
        const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1";
        const subdomain   = getTenantSlug();
        if (!isLocalhost && subdomain) {
          if (mounted) {
            setAllowed(false);
            setChecking(false);
          }
          router.replace("/(tenant)/login");
          return;
        }
      }

      if (isLoginRoute) {
        if (mounted) {
          setAllowed(true);
          setChecking(false);
        }
        return;
      }

      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          if (mounted) {
            setAllowed(false);
            setChecking(false);
          }
          router.replace("/(platform)/login");
          return;
        }

        const { data: admin } = await supabase
          .from("platform_admins")
          .select("id, is_active")
          .eq("supabase_uid", user.id)
          .eq("is_active", true)
          .maybeSingle();

        if (!admin) {
          await supabase.auth.signOut();
          if (mounted) {
            setAllowed(false);
            setChecking(false);
          }
          router.replace("/(platform)/login");
          return;
        }

        if (mounted) {
          setAllowed(true);
          setChecking(false);
        }
      } catch {
        if (mounted) {
          setAllowed(false);
          setChecking(false);
        }
        router.replace("/(platform)/login");
      }
    }

    setChecking(true);
    verifyAccess();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isLoginRoute && !session?.user) {
        setAllowed(false);
        router.replace("/(platform)/login");
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [isLoginRoute, router]);

  if (checking || (!isLoginRoute && !allowed)) {
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary }]}>
        <Spinner size="lg" label="Verifying platform access..." />
      </View>
    );
  }

  return <Slot />;
}
