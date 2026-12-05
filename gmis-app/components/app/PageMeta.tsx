/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Browser-tab title and search-engine rules for app screens (web only).
// Public entry pages (sign-in, register, find your school) are indexable;
// everything behind a sign-in is noindex. React 19 hoists these into <head>.

import { Platform } from "react-native";

export function PageMeta({ title, description, index = false }: { title: string; description?: string; index?: boolean }) {
  if (Platform.OS !== "web") return null;
  return (
    <>
      <title>{title}</title>
      {description ? <meta name="description" content={description} /> : null}
      <meta name="robots" content={index ? "index, follow" : "noindex, nofollow"} />
    </>
  );
}
