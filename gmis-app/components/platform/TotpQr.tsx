/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Authenticator-app QR for MFA enrolment (console + group portal).
// Draws the otpauth:// URI with react-native-qrcode-svg, which renders on
// web and native alike. Supabase's own qr_code is an SVG data URI that
// RN-web <Image> often shows blank and native <Image> cannot draw at all.
// Falls back to that data URI (URL-encoded) only when no URI is available.

import { Image } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useTheme } from "@/context/ThemeContext";

const SIZE = 180;

/** Re-encode an SVG data URI so browsers render it reliably. */
export function encodeSvgDataUri(src: string): string {
  const raw = src.trim();
  if (raw.startsWith("<svg")) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(raw)}`;
  const m = raw.match(/^data:image\/svg\+xml(;[^,]*)?,(.*)$/s);
  if (!m || /;base64/i.test(m[1] ?? "")) return raw;
  const body = /%3C/i.test(m[2]) ? decodeURIComponent(m[2]) : m[2];
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(body)}`;
}

export function TotpQr({ uri, fallbackSvg }: { uri?: string; fallbackSvg?: string }) {
  const { colors } = useTheme();
  if (uri) {
    return <QRCode value={uri} size={SIZE} color={colors.text.primary} backgroundColor={colors.bg.card} ecl="M" />;
  }
  if (!fallbackSvg) return null;
  return (
    <Image
      source={{ uri: encodeSvgDataUri(fallbackSvg) }}
      style={{ width: SIZE, height: SIZE }}
      resizeMode="contain"
      accessibilityLabel="QR code"
    />
  );
}
