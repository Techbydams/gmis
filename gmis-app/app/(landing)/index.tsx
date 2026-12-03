// ============================================================
// GMIS — Home (public website)
// Route: /(landing) — gmis.app with no subdomain
// Answers: What is GMIS? What can it do for my institution?
// Why should my institution adopt it?
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import Head from "expo-router/head";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, Aurora, CTA, Eyebrow, Faq, Head as SectionHead, Ico, SplitWords } from "@/components/marketing/Site";
import { Hero3D } from "@/components/marketing/Hero3D";
import { StudentDashboardMock } from "@/components/marketing/Mockups";
import { ArchitectureStack, ModuleGrid, OnboardSteps, RolePrism, SolutionGrid, naira, usePlans } from "@/components/marketing/Sections";
import { FAQ_GENERAL, INSTITUTION_TYPES } from "@/components/marketing/content";

export default function Home() {
  const { plans } = usePlans();
  const fromPrice = Math.min(...plans.filter((p) => p.billing_cycle === "monthly").map((p) => p.price_ngn));

  return (
    <>
      <Head>
        <title>GMIS — School management for every level of education</title>
        <meta name="description" content="GMIS is one platform for student records, academics, results, attendance, fees and communication, for nursery and primary schools through to universities. Every institution gets its own portal and database." />
      </Head>

      {/* ── Hero ───────────────────────────────────────── */}
      <section className="gm-hero">
        <Aurora /><div className="gm-gridbg" />
        <div className="gm-wrap gm-rel">
          <div className="gm-hero-grid">
            <div className="gm-hero-copy">
              <Eyebrow>School management for every level of education</Eyebrow>
              <h1 className="gm-display" style={{ marginTop: 24 }}>
                <SplitWords text="Run your entire institution" />{" "}
                <span className="gm-grad"><SplitWords text="from one platform." /></span>
              </h1>
              <p className="gm-lead">
                GMIS brings student records, academics and results, attendance, fees and campus communication into one system, with separate portals for students, lecturers, administrators and parents. From nursery classrooms to university faculties.
              </p>
              <div className="gm-hero-ctas">
                <A href="/contact" className="gm-btn primary lg">Book a demo <Arrow /></A>
                <A href="/platform" className="gm-btn ghost lg"><Icon name="mk-play" size={18} color="currentColor" />See how it works</A>
              </div>
              <div className="gm-hero-meta">
                <span><Icon name="mk-server" size={16} color={m.blue} />Own portal and database</span>
                <span><Icon name="mk-wallet" size={16} color={m.emerald} />No cut of school fees</span>
                <span><Icon name="mk-phone" size={16} color={m.indigo} />Web, Android and iOS</span>
              </div>
            </div>

            <div className="gm-hero-stage">
              <Hero3D />
              <div className="gm-float gm-glass keep" style={{ top: "8%", left: "2%" }}>
                <Ico name="nav-results" tone="emerald" size={18} />
                <div><strong>Results released</strong><small>CGPA updated automatically</small></div>
              </div>
              <div className="gm-float gm-glass" style={{ top: "44%", right: "-2%", animationDelay: "-2s" }}>
                <Ico name="nav-attendance" tone="blue" size={18} />
                <div><strong>214 / 240 checked in</strong><small>QR attendance · COM 213</small></div>
              </div>
              <div className="gm-float gm-glass" style={{ bottom: "8%", left: "10%", animationDelay: "-4s" }}>
                <Ico name="nav-payments" tone="gold" size={18} />
                <div><strong>Fee payment verified</strong><small>Paid to the school's account</small></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Institution types marquee ─────────────────── */}
      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <p className="gm-center gm-muted gm-small" style={{ textAlign: "center", marginBottom: 20, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 600 }}>
          One platform, configured for every kind of institution
        </p>
        <div className="gm-marquee">
          <div className="gm-marquee-track">
            {[...INSTITUTION_TYPES, ...INSTITUTION_TYPES].map((t, i) => (
              <span key={i} className="gm-pill"><Icon name="mk-ribbon" size={16} color={[m.blue, m.indigo, m.gold, m.emerald][i % 4]} />{t}</span>
            ))}
          </div>
        </div>
      </section>

      {/* ── What is GMIS ──────────────────────────────── */}
      <section className="gm-section">
        <div className="gm-wrap">
          <div className="gm-split">
            <div>
              <SectionHead eyebrow="What is GMIS" title={<>The operating system for <span className="gm-underline">your institution</span>.</>}
                lead="GMIS (GRASP Management Information System) replaces the spreadsheets, paper registers and disconnected tools most institutions run on. Every office works from the same records, and every student, lecturer and parent sees exactly what they need." />
              <div className="gm-grid gm-g2" data-stagger style={{ marginTop: -16 }}>
                {[
                  { n: 11, s: "", l: "Institution types with ready academic templates" },
                  { n: 4, s: "", l: "Role-based portals: students, lecturers, admins, parents" },
                  { n: 30, s: "", l: "Modules each institution can switch on or off" },
                  { n: 0, s: "%", l: "Platform cut taken from student fee payments" },
                ].map((x) => (
                  <div key={x.l} className="gm-stat" data-reveal>
                    <div className="n" data-count={x.n} data-suffix={x.s}>{x.n}{x.s}</div>
                    <div className="l">{x.l}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="gm-grid" data-stagger>
              {[
                { i: "mk-layers" as const, t: "blue" as const, h: "One system, not ten", d: "Records, academics, attendance, fees and communication share one data model, so there is nothing to reconcile." },
                { i: "mk-server" as const, t: "indigo" as const, h: "Your own isolated portal", d: "Each institution gets its own address and its own dedicated database. Nothing is shared with other schools." },
                { i: "mk-options" as const, t: "gold" as const, h: "Fits your structure", d: "Terms or semesters, classes or departments, NCE, ND/HND or degrees: GMIS adapts to how your institution works." },
              ].map((x) => (
                <div key={x.h} className="gm-card gm-tilt" data-reveal="right" style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
                  <Ico name={x.i} tone={x.t} />
                  <div><h3 className="gm-h3" style={{ margin: "0 0 6px" }}>{x.h}</h3><p className="gm-muted">{x.d}</p></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Product (3D scroll-in screen) ─────────────── */}
      <section className="gm-section canvas" style={{ overflow: "hidden" }}>
        <div className="gm-wrap">
          <SectionHead center eyebrow="See the product" title="A real product, not a promise."
            lead="This is the student dashboard: CGPA, registered courses, attendance, fee balance and today's timetable, all live and all from the same records the institution manages." />
          <div className="gm-stage">
            <div className="gm-screen"><StudentDashboardMock /></div>
          </div>
        </div>
      </section>

      {/* ── Modules ───────────────────────────────────── */}
      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead eyebrow="What GMIS can do" title="Every core operation, one connected platform."
            lead="Each module solves a specific operational problem. Open any of them to see how it works, its benefits and a real-world example." />
          <ModuleGrid />
          <div style={{ marginTop: 40, textAlign: "center" }}>
            <A href="/features" className="gm-btn ghost">Compare all features <Arrow /></A>
          </div>
        </div>
      </section>

      {/* ── Roles prism ───────────────────────────────── */}
      <section className="gm-section canvas">
        <div className="gm-wrap">
          <SectionHead eyebrow="Built for everyone on campus" title="Four portals. One source of truth."
            lead="Everyone signs in to the same institution and sees a portal designed for their role, with only the data that role should see." />
          <RolePrism />
        </div>
      </section>

      {/* ── Architecture ─────────────────────────────── */}
      <section className="gm-section">
        <div className="gm-wrap">
          <div className="gm-split">
            <div>
              <SectionHead eyebrow="Multi-institution architecture" title="Many institutions. Zero shared data."
                lead="GMIS is one platform, but every institution runs in its own isolated environment, with its own database, logins, files and portal address. One school's records can never appear in another's." />
              <A href="/security" className="gm-link">How we protect institutional data <Arrow /></A>
            </div>
            <ArchitectureStack />
          </div>
        </div>
      </section>

      {/* ── Solutions ─────────────────────────────────── */}
      <section className="gm-section canvas">
        <div className="gm-wrap">
          <SectionHead eyebrow="Solutions" title="Configured for how your institution works."
            lead="A primary school and a university should not have to use the same screens. GMIS starts from a template for your institution type and its terminology." />
          <SolutionGrid />
        </div>
      </section>

      {/* ── Onboarding ────────────────────────────────── */}
      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead center eyebrow="Getting started" title="From application to live portal." lead="A guided process, with our team helping you migrate your existing records." />
          <OnboardSteps />
        </div>
      </section>

      {/* ── Pricing teaser ────────────────────────────── */}
      <section className="gm-section tight">
        <div className="gm-wrap">
          <div className="gm-card glass" data-reveal="zoom" style={{ display: "flex", flexWrap: "wrap", gap: 32, alignItems: "center", justifyContent: "space-between", padding: 48, background: `linear-gradient(120deg, ${m.blueSoft}, ${m.white} 50%, ${m.goldSoft})` }}>
            <div style={{ maxWidth: 560 }}>
              <Eyebrow>Pricing</Eyebrow>
              <h2 className="gm-h2" style={{ marginTop: 16 }}>Plans from {naira(fromPrice)} a month.</h2>
              <p className="gm-lead" style={{ marginTop: 12 }}>Plans are priced by institution size, with discounts for quarterly, six-monthly and yearly billing. Student fee payments are never touched.</p>
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <A href="/pricing" className="gm-btn primary lg">View pricing <Arrow /></A>
              <A href="/pricing#calculator" className="gm-btn ghost lg">Estimate your cost</A>
            </div>
          </div>
        </div>
      </section>

      {/* ── FAQ ───────────────────────────────────────── */}
      <section className="gm-section">
        <div className="gm-wrap" style={{ maxWidth: 880 }}>
          <SectionHead center eyebrow="Questions" title="What institutions ask us." />
          <Faq items={FAQ_GENERAL} />
        </div>
      </section>

      <CTA />
    </>
  );
}
