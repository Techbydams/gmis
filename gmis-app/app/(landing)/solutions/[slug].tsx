// ============================================================
// GMIS — Solution detail (institution type)
// Route: /solutions/[slug]
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Seo } from "@/components/marketing/Seo";
import { Redirect, useLocalSearchParams } from "expo-router";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, CTA, Head as SectionHead, Ico, PageHero, toneColor } from "@/components/marketing/Site";
import { ModuleGrid } from "@/components/marketing/Sections";
import { MODULES, ROLES, SOLUTIONS, solutionBySlug } from "@/components/marketing/content";
import { SOLUTION_MEDIA } from "@/components/marketing/media";

export function generateStaticParams() {
  return SOLUTIONS.map((s) => ({ slug: s.slug }));
}

export default function SolutionDetail() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const sol = solutionBySlug(String(slug));
  if (!sol) return <Redirect href={"/solutions" as any} />;
  const mods = MODULES.filter((x) => sol.modules.includes(x.slug));
  const roles = ROLES.filter((r) => sol.roles.includes(r.slug));

  return (
    <>
      <Seo title={`GMIS for ${sol.name}`} description={sol.intro} path={`/solutions/${sol.slug}`} />
      <PageHero crumbs={[{ href: "/solutions", label: "Solutions" }, { href: `/solutions/${sol.slug}`, label: sol.name }]}
        eyebrow={`For ${sol.name}`} title={sol.headline} lead={sol.intro} media={SOLUTION_MEDIA[sol.slug]} tone={sol.tone}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 32 }} data-reveal>
          {sol.vocabulary.map((v) => (
            <div key={v.label} className="gm-card glass" style={{ padding: "14px 20px" }}>
              <div className="gm-small gm-muted">{v.label}</div>
              <div style={{ color: m.ink, fontWeight: 600 }}>{v.value}</div>
            </div>
          ))}
        </div>
      </PageHero>

      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap">
          <div className="gm-split" style={{ alignItems: "start" }}>
            <div>
              <SectionHead eyebrow="The challenge" title="What typically slows institutions like yours down." />
              <div className="gm-grid" data-stagger>
                {sol.challenges.map((c) => (
                  <div key={c} className="gm-card" data-reveal="left" style={{ display: "flex", gap: 16, alignItems: "center", padding: 20 }}>
                    <span className="gm-ico coral" style={{ width: 36, height: 36 }}><Icon name="status-warning" size={16} color={m.coral} /></span>
                    <span style={{ color: m.ink, fontWeight: 500 }}>{c}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <SectionHead eyebrow="How GMIS fits" title="What changes with GMIS." />
              <div className="gm-grid" data-stagger>
                {sol.fit.map((f) => (
                  <div key={f.title} className="gm-card glass gm-tilt" data-reveal="right" style={{ padding: 24 }}>
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      <Icon name="status-success" size={18} color={toneColor[sol.tone]} />
                      <strong style={{ color: m.ink, fontSize: 17 }}>{f.title}</strong>
                    </div>
                    <p className="gm-muted" style={{ marginTop: 8 }}>{f.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap">
          <SectionHead eyebrow="Most-used modules" title={`The modules ${sol.name.toLowerCase()} rely on most.`} />
          <ModuleGrid items={mods} />
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead eyebrow="Who uses it" title="A portal for every role." />
          <div className="gm-grid gm-g4" data-stagger>
            {roles.map((r) => (
              <A key={r.slug} href={`/for/${r.slug}`} className="gm-card gm-tilt" data-reveal>
                <Ico name={r.icon} tone={r.tone} />
                <h3 className="gm-h3">{r.name}</h3>
                <p className="gm-muted gm-small">{r.headline}</p>
                <span className="gm-link" style={{ marginTop: 16 }}>Learn more <Arrow /></span>
              </A>
            ))}
          </div>
        </div>
      </section>
      <CTA title={`See GMIS set up for ${sol.name.toLowerCase()}.`} />
    </>
  );
}
