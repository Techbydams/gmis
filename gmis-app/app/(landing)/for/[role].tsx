// ============================================================
// GMIS — Role page (students / lecturers / administrators / parents)
// Route: /for/[role]
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Seo } from "@/components/marketing/Seo";
import { Redirect, useLocalSearchParams } from "expo-router";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, CTA, Head as SectionHead, Ico, PageHero, toneColor } from "@/components/marketing/Site";
import { MockFor, PhoneMock, StudentDashboardMock } from "@/components/marketing/Mockups";
import { ROLES, roleBySlug } from "@/components/marketing/content";
import { ROLE_MEDIA } from "@/components/marketing/media";

export function generateStaticParams() {
  return ROLES.map((r) => ({ role: r.slug }));
}

export default function RolePage() {
  const { role } = useLocalSearchParams<{ role: string }>();
  const r = roleBySlug(String(role));
  if (!r) return <Redirect href="/" />;
  const others = ROLES.filter((x) => x.slug !== r.slug);
  const screen = r.slug === "students" ? <StudentDashboardMock /> : r.slug === "administrators" ? <MockFor kind="admin" /> : r.slug === "lecturers" ? <MockFor kind="attendance" /> : null;

  return (
    <>
      <Seo title={`GMIS for ${r.name}`} description={r.intro} path={`/for/${r.slug}`} />
      <PageHero crumbs={[{ href: `/for/${r.slug}`, label: `For ${r.name}` }]} eyebrow={`For ${r.name}`} title={r.headline} lead={r.intro} media={ROLE_MEDIA[r.slug]} tone={r.tone} />

      <section className="gm-section tight" style={{ paddingTop: 0, overflow: "hidden" }}>
        <div className="gm-wrap">
          <div className="gm-split">
            <div className="gm-stage" style={{ order: 0 }}>
              <div className="gm-screen">{screen ?? <PhoneMock variant="parent" />}</div>
            </div>
            <div data-reveal="right">
              {r.slug !== "parents" && <PhoneMock variant={r.slug === "lecturers" ? "lecturer" : r.slug === "parents" ? "parent" : "student"} />}
              {r.slug === "parents" && (
                <div className="gm-card glass">
                  <h3 className="gm-h3" style={{ marginTop: 0 }}>Linked to your child's record</h3>
                  <p className="gm-muted" style={{ marginTop: 8 }}>Parent access is tied to the student's record held by the institution, so you see the same results, fees and attendance the school sees.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap">
          <SectionHead eyebrow="What you can do" title={`Everything ${r.name.toLowerCase()} need, in one portal.`} />
          <div className="gm-grid gm-g3" data-stagger>
            {r.can.map((c) => (
              <div key={c.title} className="gm-card gm-tilt" data-reveal="flip">
                <Ico name={c.icon} tone={r.tone} />
                <h3 className="gm-h3">{c.title}</h3>
                <p className="gm-muted">{c.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap" style={{ maxWidth: 860 }}>
          <SectionHead center eyebrow="A day with GMIS" title="What it looks like in practice." />
          <div className="gm-grid" data-stagger style={{ gap: 0 }}>
            {r.day.map((d, i) => (
              <div key={d.time} data-reveal="left" style={{ display: "grid", gridTemplateColumns: "90px 24px 1fr", gap: 16, alignItems: "start" }}>
                <strong style={{ color: m.ink, fontFamily: "var(--font-display)", paddingTop: 2 }}>{d.time}</strong>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", height: "100%" }}>
                  <span style={{ width: 14, height: 14, borderRadius: 99, background: toneColor[r.tone], boxShadow: `0 0 0 5px ${m.blueAlpha8}`, marginTop: 6 }} />
                  {i < r.day.length - 1 && <span style={{ flex: 1, width: 2, background: m.line, minHeight: 48 }} />}
                </div>
                <p style={{ paddingBottom: 32, color: m.body }}>{d.text}</p>
              </div>
            ))}
          </div>
          <p className="gm-small gm-muted gm-center" style={{ textAlign: "center" }}>Illustrative day.</p>
        </div>
      </section>

      <section className="gm-section tight canvas">
        <div className="gm-wrap">
          <SectionHead eyebrow="Other portals" title="Connected to everyone else." />
          <div className="gm-grid gm-g3" data-stagger>
            {others.map((o) => (
              <A key={o.slug} href={`/for/${o.slug}`} className="gm-card gm-tilt" data-reveal>
                <Ico name={o.icon} tone={o.tone} />
                <h3 className="gm-h3">{o.name}</h3>
                <p className="gm-muted gm-small">{o.headline}</p>
                <span className="gm-link" style={{ marginTop: 16 }}>Explore <Arrow /></span>
              </A>
            ))}
          </div>
        </div>
      </section>
      <CTA />
    </>
  );
}
