/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// /console → /console/dashboard (the layout sends signed-out visitors to /console/login)
import { Redirect } from "expo-router";

export default function PlatformIndex() {
  return <Redirect href={"/console/dashboard" as any} />;
}
