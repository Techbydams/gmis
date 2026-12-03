// ============================================================
// GMIS — Features overview
// Route: /features
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import Head from "expo-router/head";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, CTA, Head as SectionHead, Ico, PageHero, toneColor } from "@/components/marketing/Site";
import { ModuleGrid } from "@/components/marketing/Sections";
import { MODULES } from "@/components/marketing/content";

export default function Features() {
  return (
    <>
      <Head>
        <title>Features — GMIS</title>
        <meta name="description" content="Student management, academic management and results, QR attendance, fees and payments, administration, communication and an AI study assistant: every GMIS module explained." />
      </Head>
      <PageHero eyebrow="Features" title="Everything your institution runs on, explained."
        lead="GMIS is organised into modules, and each one solves a specific operational problem. Here is what each module does, how it works and what it changes for your institution." />

      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap"><ModuleGrid /></div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap">
          <SectionHead eyebrow="Capability index" title="Every capability, at a glance."
            lead="Items marked Coming soon are on the roadmap and not yet available." />
          <div className="gm-grid gm-g2" data-stagger>
            {MODULES.map((x) => (
              <div key={x.slug} className="gm-card" data-reveal>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <Ico name={x.icon} tone={x.tone} />
                  <div><h3 className="gm-h3" style={{ margin: 0 }}>{x.name}</h3><div className="gm-muted gm-small">{x.short}</div></div>
                </div>
                <ul style={{ display: "grid", gap: 10, marginTop: 20 }}>
                  {x.capabilities.map((c) => (
                    <li key={c.title} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 15 }}>
                      <Icon name={c.soon ? "mk-time" : "ui-check"} size={15} color={c.soon ? m.goldInk : toneColor[x.tone]} />
                      <span style={{ color: m.ink }}>{c.title}</span>
                      {c.soon && <span className="gm-badge-soon">Coming soon</span>}
                    </li>
                  ))}
                </ul>
                <A href={`/features/${x.slug}`} className="gm-link" style={{ marginTop: 20 }}>Read the full breakdown <Arrow /></A>
              </div>
            ))}
          </div>
        </div>
      </section>
      <CTA title="Want to see a module running?" lead="We'll walk you through the modules that matter most to your institution, using your own structure." />
    </>
  );
}
