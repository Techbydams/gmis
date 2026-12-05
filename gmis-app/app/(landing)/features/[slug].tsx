// ============================================================
// GMIS — Feature module detail
// Route: /features/[slug]
// Explanation · capabilities · benefits · how it works ·
// product screen · practical example
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Seo } from "@/components/marketing/Seo";
import { Redirect, useLocalSearchParams } from "expo-router";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, CTA, Checks, Eyebrow, Head as SectionHead, Ico, PageHero, toneColor } from "@/components/marketing/Site";
import { MockFor } from "@/components/marketing/Mockups";
import { MODULES, moduleBySlug } from "@/components/marketing/content";
import { FEATURE_MEDIA } from "@/components/marketing/media";

export function generateStaticParams() {
  return MODULES.map((x) => ({ slug: x.slug }));
}

export default function FeatureDetail() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const mod = moduleBySlug(String(slug));
  if (!mod) return <Redirect href={"/features" as any} />;
  const idx = MODULES.indexOf(mod);
  const next = MODULES[(idx + 1) % MODULES.length];

  return (
    <>
      <Seo title={`${mod.name} — GMIS`} description={mod.summary} path={`/features/${mod.slug}`} />
      <PageHero crumbs={[{ href: "/features", label: "Features" }, { href: `/features/${mod.slug}`, label: mod.name }]}
        eyebrow={mod.name} title={mod.tagline} lead={mod.summary} media={FEATURE_MEDIA[mod.slug]} tone={mod.tone}>
        <div className="gm-hero-ctas">
          <A href="/contact" className="gm-btn primary">See it in a demo <Arrow /></A>
          <A href="#how" className="gm-btn ghost">How it works</A>
        </div>
      </PageHero>

      {/* Product screen */}
      <section className="gm-section tight" style={{ paddingTop: 0, overflow: "hidden" }}>
        <div className="gm-wrap">
          <div className="gm-stage"><div className="gm-screen"><MockFor kind={mod.mock} /></div></div>
        </div>
      </section>

      {/* Problem → capabilities */}
      <section className="gm-section">
        <div className="gm-wrap">
          <div className="gm-split" style={{ alignItems: "start" }}>
            <div style={{ position: "sticky", top: 120 }}>
              <SectionHead eyebrow="The problem" title="Why this module exists." lead={mod.problem} />
              <div className="gm-card glass" data-reveal>
                <h3 className="gm-h3" style={{ marginTop: 0 }}>Benefits</h3>
                <div style={{ marginTop: 16 }}><Checks items={mod.benefits} tone={mod.tone} /></div>
              </div>
            </div>
            <div className="gm-grid" data-stagger>
              {mod.capabilities.map((c) => (
                <div key={c.title} className="gm-card gm-tilt" data-reveal="right" data-tilt-max="4" style={{ padding: 24 }}>
                  <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                    <Icon name={c.soon ? "mk-time" : "status-success"} size={18} color={c.soon ? m.goldInk : toneColor[mod.tone]} />
                    <strong style={{ color: m.ink, fontSize: 17 }}>{c.title}</strong>
                    {c.soon && <span className="gm-badge-soon">Coming soon</span>}
                  </div>
                  <p className="gm-muted" style={{ marginTop: 8 }}>{c.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="gm-section canvas" id="how">
        <div className="gm-wrap">
          <SectionHead center eyebrow="How it works" title={`${mod.name}, step by step.`} />
          <div className="gm-steps" data-stagger style={mod.how.length === 3 ? { gridTemplateColumns: "repeat(3,1fr)" } : undefined}>
            {mod.how.map((s, i) => (
              <div key={s.title} className="gm-step" data-reveal>
                <div className="gm-step-n">0{i + 1}</div>
                <h3>{s.title}</h3>
                <p className="gm-muted">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Practical example */}
      <section className="gm-section">
        <div className="gm-wrap" style={{ maxWidth: 920 }}>
          <div className="gm-example" data-reveal="zoom">
            <Eyebrow>In practice</Eyebrow>
            <h3 className="gm-h2" style={{ marginTop: 16, fontSize: "clamp(26px,3vw,36px)" }}>{mod.example.title}</h3>
            <p className="gm-lead" style={{ marginTop: 16, maxWidth: "none" }}>{mod.example.body}</p>
            <p className="gm-small gm-muted" style={{ marginTop: 16 }}>Illustrative scenario showing how institutions use this module.</p>
          </div>
        </div>
      </section>

      {/* Next module */}
      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap">
          <A href={`/features/${next.slug}`} className="gm-card gm-tilt" data-reveal style={{ display: "flex", alignItems: "center", gap: 24, justifyContent: "space-between", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
              <Ico name={next.icon} tone={next.tone} />
              <div><div className="gm-muted gm-small">Next module</div><h3 className="gm-h3" style={{ margin: 0 }}>{next.name}</h3></div>
            </div>
            <span className="gm-link">Continue <Arrow /></span>
          </A>
        </div>
      </section>
      <CTA />
    </>
  );
}
