/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// /platform → /platform/dashboard (the layout sends signed-out visitors to /platform/login)
import { Redirect } from "expo-router";

export default function PlatformIndex() {
  return <Redirect href={"/platform/dashboard" as any} />;
}
