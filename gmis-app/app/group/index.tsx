/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// /group → /group/dashboard (the layout sends signed-out visitors to /group/login)
import { Redirect } from "expo-router";

export default function GroupIndex() {
  return <Redirect href={"/group/dashboard" as any} />;
}
