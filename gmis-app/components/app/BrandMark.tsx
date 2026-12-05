/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// The logo shown on loaders: the school's logo when known and loadable,
// otherwise the GMIS mark. Plain <Image> with an error fallback, contained
// (never stretched) inside a square box.

import { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { sanitiseLogoUrl } from "@/lib/tenantBranding";

const GMIS_MARK = require("@/assets/gmis_logo_light.png");

export function BrandMark({ logoUrl, name, size = 56 }: { logoUrl?: string | null; name?: string | null; size?: number }) {
  const safe = sanitiseLogoUrl(logoUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [safe]);
  const school = !!safe && !failed;
  return (
    <View style={{ width: size, height: size }}>
      <Image
        source={school ? { uri: safe! } : GMIS_MARK}
        style={styles.img}
        resizeMode="contain"
        onError={() => setFailed(true)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={school && name ? `${name} logo` : name ? `${name}` : "GMIS logo"}
      />
    </View>
  );
}

const styles = StyleSheet.create({ img: { width: "100%", height: "100%" } });
