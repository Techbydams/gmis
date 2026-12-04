/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// One way to output printable documents on every platform:
//   web     → browser print dialog (Save as PDF available there)
//   iOS/Android → real PDF file, then the share sheet (save, WhatsApp, email…)

import { Platform } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export async function outputDocument(html: string, opts: { title: string }): Promise<void> {
  if (Platform.OS === "web") {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: opts.title });
  } else {
    await Print.printAsync({ uri });
  }
}
