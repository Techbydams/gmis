// ============================================================
// GMIS — Resources (guides, FAQ, glossary)
// Route: /resources
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import Head from "expo-router/head";
import { marketing as m } from "@/theme/tokens";
import { CTA, Faq, Head as SectionHead, Ico, PageHero } from "@/components/marketing/Site";
import { FAQ_GENERAL, FAQ_PRICING, GUIDES } from "@/components/marketing/content";

const GLOSSARY: [string, string][] = [
  ["Portal", "Your institution's own GMIS address, e.g. yourschool.gmis.app."],
  ["Tenant", "One institution's isolated environment: its database, users and files."],
  ["Academic template", "The preset structure (stages, levels, terms or semesters) your portal starts from."],
  ["Module", "A feature area, such as results, attendance or elections, that can be switched on or off."],
  ["Result release", "The step where the exam office publishes submitted scores to students."],
  ["CGPA", "Cumulative grade point average across all released results."],
];

export default function Resources() {
  return (
    <>
      <Head>
        <title>Resources — GMIS guides and FAQ</title>
        <meta name="description" content="Step-by-step GMIS guides for onboarding, CSV imports, releasing results and connecting payments, plus FAQs and a glossary." />
      </Head>
      <PageHero eyebrow="Resources" title="Guides to get the most from GMIS."
        lead="Practical, step-by-step guides for administrators, plus answers to the questions institutions ask most." />

      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap">
          <div className="gm-grid gm-g2" data-stagger>
            {GUIDES.map((g) => (
              <article key={g.title} className="gm-card gm-tilt" data-reveal="flip" data-tilt-max="4">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Ico name={g.icon} tone={g.tone} /><span className="gm-chip">{g.read} read</span>
                </div>
                <h3 className="gm-h3">{g.title}</h3>
                <ol className="gm-vsteps" style={{ marginTop: 20, padding: 0, listStyle: "none" }}>
                  {g.steps.map((s) => <li key={s} className="gm-vstep"><span style={{ paddingTop: 6 }}>{s}</span></li>)}
                </ol>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap" style={{ maxWidth: 880 }}>
          <SectionHead center eyebrow="FAQ" title="Frequently asked questions." />
          <Faq items={[...FAQ_GENERAL, ...FAQ_PRICING]} />
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead eyebrow="Glossary" title="GMIS terms, in plain language." />
          <div className="gm-grid gm-g3" data-stagger>
            {GLOSSARY.map(([t, d]) => (
              <div key={t} className="gm-card" data-reveal>
                <strong style={{ color: m.ink, fontFamily: "var(--font-display)", fontSize: 18 }}>{t}</strong>
                <p className="gm-muted" style={{ marginTop: 8 }}>{d}</p>
              </div>
            ))}
          </div>
          <p className="gm-muted" style={{ marginTop: 32 }}>More articles and video walkthroughs are on the way.</p>
        </div>
      </section>
      <CTA title="Can't find what you need?" lead="Our team will answer your questions directly. Send us a message or book a walkthrough." />
    </>
  );
}
