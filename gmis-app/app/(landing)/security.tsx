// ============================================================
// GMIS — Security
// Route: /security
// Only architecture facts that GMIS actually implements; no
// certifications or compliance badges are claimed.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import Head from "expo-router/head";
import { A, CTA, Checks, Head as SectionHead, Ico, PageHero } from "@/components/marketing/Site";
import { ArchitectureStack } from "@/components/marketing/Sections";
import { CONTACT, SECURITY } from "@/components/marketing/content";

export default function SecurityPage() {
  return (
    <>
      <Head>
        <title>Security — GMIS</title>
        <meta name="description" content="How GMIS protects institutional data: a dedicated database per institution, role-based access, approval before access, encryption in transit and server-side payment verification." />
      </Head>
      <PageHero eyebrow="Security" title="Your institution's data stays your institution's."
        lead="Student records are among the most sensitive data an organisation holds. GMIS was designed around isolation, least-privilege access and verification from the start." />

      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap">
          <div className="gm-grid gm-g4" data-stagger>
            {SECURITY.map((s, i) => (
              <div key={s.title} className="gm-card gm-tilt" data-reveal="flip">
                <Ico name={s.icon} tone={(["blue", "indigo", "emerald", "gold"] as const)[i % 4]} />
                <h3 className="gm-h3">{s.title}</h3>
                <p className="gm-muted">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap">
          <div className="gm-split">
            <div>
              <SectionHead eyebrow="Isolation by design" title="Separate infrastructure, not just separate rows."
                lead="Each institution's data lives in its own database project, with its own authentication and storage. Other institutions' accounts cannot sign in to it." />
              <Checks items={["Separate database per institution", "Separate user accounts per institution", "Privileged keys never shipped to browsers or apps", "Public lookups served through restricted views"]} />
            </div>
            <ArchitectureStack />
          </div>
        </div>
      </section>

      <section className="gm-section">
        <div className="gm-wrap">
          <div className="gm-grid gm-g2" data-stagger>
            <div className="gm-card glass" data-reveal>
              <h3 className="gm-h3" style={{ marginTop: 0 }}>Access control</h3>
              <div style={{ marginTop: 16 }}><Checks tone="blue" items={["Four distinct role portals", "Students approved by an administrator before access", "Lecturers see only their allocated courses", "Parents see only their linked child's record", "Administrators can suspend access instantly"]} /></div>
            </div>
            <div className="gm-card glass" data-reveal>
              <h3 className="gm-h3" style={{ marginTop: 0 }}>Payments</h3>
              <div style={{ marginTop: 16 }}><Checks tone="gold" items={["Processed by Paystack, not stored by GMIS", "Paid into the institution's own account", "Each payment verified with the gateway on the server", "Amount, reference and currency checked against the invoice", "No card details ever touch GMIS servers"]} /></div>
            </div>
          </div>
        </div>
      </section>

      <section className="gm-section tight">
        <div className="gm-wrap" style={{ maxWidth: 860 }}>
          <div className="gm-card" data-reveal style={{ textAlign: "center", padding: 48 }}>
            <Ico name="mk-mail" tone="indigo" />
            <h3 className="gm-h3">Found a security issue?</h3>
            <p className="gm-muted" style={{ marginTop: 8 }}>Please report it privately to <A href={`mailto:${CONTACT.email}`} className="gm-link">{CONTACT.email}</A>. We'll respond and keep you updated while we fix it.</p>
          </div>
        </div>
      </section>
      <CTA title="Have a security questionnaire?" lead="Send it over. We'll answer it in detail and walk your ICT team through the architecture." />
    </>
  );
}
