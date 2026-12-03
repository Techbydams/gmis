/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useMemo } from "react";
import { useTenant } from "@/context/TenantContext";
import { useT } from "@/lib/i18n";
import { resolveTerms, isK12, type Terms } from "@/lib/terminology";

/**
 * Institution-aware vocabulary for the current screen.
 *   const { terms } = useTerminology();          // terms.learner → "Pupil"
 *   const { terms } = useTerminology("primary"); // stage-specific wording
 */
export function useTerminology(stageKey?: string | null): { terms: Terms; k12: boolean } {
  const { tenant } = useTenant();
  const { language } = useT();
  const category = tenant?.config?.institutionCategory ?? null;
  const overrides = tenant?.config?.terminologyOverrides ?? null;

  return useMemo(
    () => ({
      terms: resolveTerms(category, language, stageKey, overrides),
      k12:   isK12(category),
    }),
    [category, language, stageKey, overrides],
  );
}
