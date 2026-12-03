// ============================================================
// GMIS — Contact / Book a demo
// Route: /contact
// No lead backend yet: the form composes an email or WhatsApp
// message that the visitor sends from their own app.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import Head from "expo-router/head";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, Checks, Ico, PageHero } from "@/components/marketing/Site";
import { CONTACT, SOLUTIONS } from "@/components/marketing/content";

export default function Contact() {
  const [f, setF] = useState({ name: "", role: "", institution: "", type: SOLUTIONS[4].name, size: "", phone: "", message: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ready = f.name.trim() && f.institution.trim();

  const body = [
    `Demo request — ${f.institution}`, "",
    `Name: ${f.name}`, `Role: ${f.role}`, `Institution: ${f.institution}`,
    `Institution type: ${f.type}`, `Approx. students: ${f.size}`, `Phone: ${f.phone}`, "", f.message,
  ].join("\n");
  const mailto = `mailto:${CONTACT.email}?subject=${encodeURIComponent(`GMIS demo request — ${f.institution}`)}&body=${encodeURIComponent(body)}`;
  const wa = `${CONTACT.waLink}?text=${encodeURIComponent(body)}`;

  return (
    <>
      <Head>
        <title>Contact & book a demo — GMIS</title>
        <meta name="description" content="Book a GMIS walkthrough for your institution, or reach the team by email or WhatsApp." />
      </Head>
      <PageHero eyebrow="Contact" title="Let's look at GMIS for your institution."
        lead="Book a walkthrough and we'll show you GMIS set up for your type of institution, answer your questions, and plan your onboarding and data migration." />

      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap">
          <div className="gm-split" style={{ alignItems: "start" }}>
            <form className="gm-card glass gm-form" data-reveal="left" onSubmit={(e) => e.preventDefault()} style={{ padding: 40 }}>
              <h2 className="gm-h3" style={{ margin: 0 }}>Request a demo</h2>
              <div className="gm-grid gm-g2" style={{ gap: 16 }}>
                <label>Your name<input value={f.name} onChange={set("name")} autoComplete="name" required /></label>
                <label>Your role<input value={f.role} onChange={set("role")} placeholder="e.g. Registrar, ICT Director" /></label>
              </div>
              <label>Institution<input value={f.institution} onChange={set("institution")} autoComplete="organization" required /></label>
              <div className="gm-grid gm-g2" style={{ gap: 16 }}>
                <label>Institution type
                  <select value={f.type} onChange={set("type")}>{SOLUTIONS.map((s) => <option key={s.slug}>{s.name}</option>)}</select>
                </label>
                <label>Approx. students<input value={f.size} onChange={set("size")} inputMode="numeric" placeholder="e.g. 1,500" /></label>
              </div>
              <label>Phone (optional)<input value={f.phone} onChange={set("phone")} autoComplete="tel" inputMode="tel" /></label>
              <label>What would you like to see?<textarea rows={4} value={f.message} onChange={set("message")} placeholder="e.g. results workflow, fee collection, migrating from spreadsheets" /></label>
              <div className="gm-hero-ctas" style={{ marginTop: 8 }}>
                <a className="gm-btn primary" href={ready ? mailto : undefined} aria-disabled={!ready} style={{ opacity: ready ? 1 : 0.5, pointerEvents: ready ? "auto" : "none" }}>
                  <Icon name="mk-mail" size={18} color="currentColor" />Send by email
                </a>
                <a className="gm-btn ghost" href={ready ? wa : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!ready} style={{ opacity: ready ? 1 : 0.5, pointerEvents: ready ? "auto" : "none" }}>
                  <Icon name="mk-whatsapp" size={18} color={m.emerald} />Send on WhatsApp
                </a>
              </div>
              <p className="gm-small gm-muted">This opens your email or WhatsApp app with your request filled in. Nothing is sent until you press send there.</p>
            </form>

            <div className="gm-grid" data-stagger>
              <A href={`mailto:${CONTACT.email}`} className="gm-card gm-tilt" data-reveal="right" style={{ display: "flex", gap: 20, alignItems: "center" }}>
                <Ico name="mk-mail" tone="blue" />
                <div><div className="gm-muted gm-small">Email</div><strong style={{ color: m.ink, fontSize: 18 }}>{CONTACT.email}</strong></div>
              </A>
              <A href={CONTACT.waLink} className="gm-card gm-tilt" data-reveal="right" style={{ display: "flex", gap: 20, alignItems: "center" }}>
                <Ico name="mk-whatsapp" tone="emerald" />
                <div><div className="gm-muted gm-small">WhatsApp</div><strong style={{ color: m.ink, fontSize: 18 }}>{CONTACT.whatsapp}</strong></div>
              </A>
              <div className="gm-card glass" data-reveal="right">
                <h3 className="gm-h3" style={{ marginTop: 0 }}>What happens in a demo</h3>
                <div style={{ marginTop: 16 }}><Checks items={["We show GMIS configured for your institution type", "We walk through the workflows you care about most", "We answer security and data-migration questions", "You leave with a recommended plan and onboarding timeline"]} /></div>
              </div>
              <A href="/register" className="gm-card gm-tilt" data-reveal="right" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, background: `linear-gradient(120deg, ${m.blueSoft}, ${m.white})` }}>
                <div><strong style={{ color: m.ink, fontSize: 18 }}>Ready to start?</strong><div className="gm-muted gm-small">Submit your institution's application directly.</div></div>
                <span className="gm-link">Apply <Arrow /></span>
              </A>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
