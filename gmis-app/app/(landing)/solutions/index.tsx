// ============================================================
// GMIS — Solutions overview (by institution type)
// Route: /solutions
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import Head from "expo-router/head";
import { CTA, Head as SectionHead, Ico, PageHero } from "@/components/marketing/Site";
import { SolutionGrid } from "@/components/marketing/Sections";

const PRINCIPLES = [
  { i: "mk-options" as const, t: "blue" as const, h: "Academic structure templates", d: "Each institution type starts from a template with its own stages, such as nursery and primary, JSS and SSS, NCE, ND and HND, or undergraduate and postgraduate, so the portal uses your terminology from day one." },
  { i: "mk-layers" as const, t: "indigo" as const, h: "Multi-stage institutions", d: "Combined schools and universities can run several stages under one institution, each with its own levels." },
  { i: "mk-language" as const, t: "gold" as const, h: "Local by default", d: "Currency, date format and locale are configured per institution, ready for schools inside and outside Nigeria." },
];

export default function Solutions() {
  return (
    <>
      <Head>
        <title>Solutions by institution type — GMIS</title>
        <meta name="description" content="GMIS for nursery and primary schools, secondary schools, Colleges of Education, polytechnics, universities, and vocational and professional institutes." />
      </Head>
      <PageHero eyebrow="Solutions" title="One platform, shaped to your kind of institution."
        lead="A nursery school and a university share the same core needs: records, teaching, assessment, fees and parents. But they organise them very differently. GMIS adapts to the difference." />
      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap"><SolutionGrid /></div>
      </section>
      <section className="gm-section canvas">
        <div className="gm-wrap">
          <SectionHead eyebrow="How GMIS adapts" title="Configured at setup, not customised by hand." />
          <div className="gm-grid gm-g3" data-stagger>
            {PRINCIPLES.map((p) => (
              <div key={p.h} className="gm-card gm-tilt" data-reveal>
                <Ico name={p.i} tone={p.t} />
                <h3 className="gm-h3">{p.h}</h3>
                <p className="gm-muted">{p.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <CTA title="Not sure which setup fits your institution?" lead="Tell us how your institution is organised, and we'll show you how GMIS maps to it." />
    </>
  );
}
