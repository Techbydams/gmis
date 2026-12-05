// ============================================================
// GMIS — Platform (the whole system explained)
// Route: /product (renamed from /platform so it never looks like the admin console)
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Seo } from "@/components/marketing/Seo";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, CTA, Checks, Head as SectionHead, Ico, PageHero } from "@/components/marketing/Site";
import { ArchitectureStack, OnboardSteps, RolePrism } from "@/components/marketing/Sections";
import { MockFor, PhoneMock, StudentDashboardMock } from "@/components/marketing/Mockups";

const LAYERS = [
  { i: "mk-network" as const, t: "blue" as const, h: "The GMIS platform", d: "Shared product, updates and onboarding, maintained by DAMS Technologies. Institutions apply, get approved and are provisioned from here." },
  { i: "mk-server" as const, t: "indigo" as const, h: "Your institution's environment", d: "A dedicated database, logins and file storage for your institution only, reached at your own portal address." },
  { i: "mk-options" as const, t: "gold" as const, h: "Your configuration", d: "Academic structure, grading, fees, payment gateway, branding and which modules are switched on." },
  { i: "mk-phone" as const, t: "emerald" as const, h: "Four role portals", d: "Students, lecturers, administrators and parents sign in to the same institution and see their own portal." },
];

export default function PlatformPage() {
  return (
    <>
      <Seo title="The GMIS platform — how it works" description="How GMIS works: one platform, an isolated environment per institution, configurable academic structures and four role-based portals across web, Android and iOS." path="/product" />
      <PageHero eyebrow="Platform" title="How GMIS works, end to end."
        lead="GMIS is a multi-institution platform. Every institution gets its own isolated environment and portal, configured to its structure, with separate experiences for each role. Here is the whole system, layer by layer." />

      <section className="gm-section tight" style={{ paddingTop: 0, overflow: "hidden" }}>
        <div className="gm-wrap">
          <div className="gm-stage"><div className="gm-screen"><MockFor kind="admin" /></div></div>
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead eyebrow="The layers" title="Four layers, one coherent system." />
          <div className="gm-grid gm-g4" data-stagger>
            {LAYERS.map((l, i) => (
              <div key={l.h} className="gm-card gm-tilt" data-reveal="flip">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Ico name={l.i} tone={l.t} /><span className="gm-chip">Layer {i + 1}</span>
                </div>
                <h3 className="gm-h3">{l.h}</h3>
                <p className="gm-muted">{l.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap">
          <div className="gm-split">
            <div>
              <SectionHead eyebrow="Multi-institution, isolated" title="Built so institutions never share data."
                lead="Many platforms keep every school in one big database and separate them with filters. GMIS gives each institution its own database instead, so one school's data cannot leak into another's through a bug in a query." />
              <Checks items={["Own portal address, e.g. yourschool.gmis.app", "Own database, authentication and files", "Own payment-gateway account for fees", "Own configuration and module switches"]} />
            </div>
            <ArchitectureStack />
          </div>
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead eyebrow="Role-based portals" title="Each person gets the portal for their role."
            lead="At sign-in, GMIS works out who someone is (student, lecturer, administrator or parent) and opens the matching portal. Students can sign in with their matric number." />
          <RolePrism />
        </div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap">
          <div className="gm-split rev">
            <div>
              <SectionHead eyebrow="Everywhere your people are" title="Web, Android and iOS from one product."
                lead="GMIS is built as a single cross-platform app. The web portal works in any modern browser, and the same experience is built for Android and iOS, so a feature shipped once reaches every device." />
              <div className="gm-grid gm-g3" data-stagger style={{ marginTop: 8 }}>
                {([["mk-desktop", "Web portal"], ["mk-phone", "Android"], ["mk-phone", "iOS"]] as const).map(([ic, l]) => (
                  <div key={l} className="gm-card" data-reveal style={{ padding: 20, textAlign: "center" }}>
                    <Icon name={ic} size={26} color={m.blue} /><div style={{ marginTop: 8, color: m.ink, fontWeight: 600 }}>{l}</div>
                  </div>
                ))}
              </div>
            </div>
            <div data-reveal="zoom"><PhoneMock /></div>
          </div>
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead eyebrow="Configurable, not custom-built" title="Adapts to your institution without custom code." />
          <div className="gm-grid gm-g3" data-stagger>
            {[
              { i: "mk-options" as const, t: "blue" as const, h: "Academic templates", d: "Start from the template for your institution type: K-12 stages, NCE, ND/HND, degree programmes or custom." },
              { i: "mk-layers" as const, t: "indigo" as const, h: "Module switches", d: "Turn modules such as elections, the social feed or the AI assistant on or off at any time." },
              { i: "mk-language" as const, t: "gold" as const, h: "Locale and currency", d: "Currency, date format and language settings per institution." },
              { i: "academic-grade" as const, t: "emerald" as const, h: "Grading rules", d: "Your own grade bands and grade points drive every GPA and CGPA." },
              { i: "mk-wallet" as const, t: "coral" as const, h: "Payment gateway", d: "Connect the institution's own Paystack account for fees." },
              { i: "mk-id" as const, t: "blue" as const, h: "Branding", d: "Your institution's name and logo across its portal and ID cards." },
            ].map((x) => (
              <div key={x.h} className="gm-card gm-tilt" data-reveal>
                <Ico name={x.i} tone={x.t} /><h3 className="gm-h3">{x.h}</h3><p className="gm-muted">{x.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="gm-section canvas" style={{ overflow: "hidden" }}>
        <div className="gm-wrap">
          <SectionHead center eyebrow="Connected data" title="Every module writes to the same record."
            lead="A course registration creates the result slot. A released result updates the CGPA. A verified payment counts towards clearance. Data flows through the system instead of being re-typed." />
          <div className="gm-stage"><div className="gm-screen"><StudentDashboardMock /></div></div>
          <div style={{ textAlign: "center", marginTop: 40 }}><A href="/features" className="gm-btn ghost">Explore every module <Arrow /></A></div>
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead center eyebrow="Getting started" title="How an institution joins GMIS." />
          <OnboardSteps />
        </div>
      </section>
      <CTA />
    </>
  );
}
