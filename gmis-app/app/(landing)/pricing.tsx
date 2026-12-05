// ============================================================
// GMIS — Pricing
// Route: /pricing
// Plans are read live from platform public.subscription_plans
// (anon SELECT), falling back to a snapshot. Billing-cycle
// toggle, size-based cost estimator, comparison table, FAQ.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Seo } from "@/components/marketing/Seo";
import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { A, Arrow, CTA, Checks, Eyebrow, Faq, Head as SectionHead, PageHero } from "@/components/marketing/Site";
import { naira, usePlans, type Plan } from "@/components/marketing/Sections";
import { FAQ_PRICING } from "@/components/marketing/content";

const CYCLES = [
  { key: "monthly", label: "Monthly", months: 1 },
  { key: "quarterly", label: "Quarterly", months: 3 },
  { key: "biannual", label: "6 months", months: 6 },
  { key: "yearly", label: "Yearly", months: 12 },
] as const;
type CycleKey = (typeof CYCLES)[number]["key"];
const PER: Record<string, string> = { monthly: "month", quarterly: "quarter", biannual: "6 months", yearly: "year" };

const TIERS = [
  { tier: "Starter", blurb: "For small schools getting organised.", popular: false },
  { tier: "Pro", blurb: "For growing institutions with several departments.", popular: true },
  { tier: "Enterprise", blurb: "For universities and large multi-stage institutions.", popular: false },
];

const tierOf = (p: Plan) => p.name.split(" ")[0];
const cap = (n: number) => (n >= 9999 ? "Unlimited*" : n.toLocaleString("en-NG"));
// "Up to 500 students", but "Unlimited* students" (never "Up to Unlimited*").
const limit = (n: number, what: string) =>
  n >= 9999
    ? <><strong>Unlimited*</strong> {what}</>
    : <>Up to <strong>{cap(n)}</strong> {what}</>;

export default function Pricing() {
  const { plans, live } = usePlans();
  const [cycle, setCycle] = useState<CycleKey>("yearly");
  const [students, setStudents] = useState(800);

  const byTier = useMemo(() => {
    const out: Record<string, Partial<Record<CycleKey, Plan>>> = {};
    plans.forEach((p) => { (out[tierOf(p)] ||= {})[p.billing_cycle as CycleKey] = p; });
    return out;
  }, [plans]);

  const monthlyOf = (tier: string) => byTier[tier]?.monthly?.price_ngn;
  const planFor = (tier: string) => byTier[tier]?.[cycle] ?? byTier[tier]?.yearly ?? byTier[tier]?.monthly;
  const savingPct = (tier: string, p?: Plan) => {
    const mo = monthlyOf(tier); const months = CYCLES.find((c) => c.key === p?.billing_cycle)?.months || 1;
    if (!mo || !p || months === 1) return 0;
    return Math.round((1 - p.price_ngn / (mo * months)) * 100);
  };

  // Estimator: smallest tier whose capacity covers the student count
  const recommended = TIERS.map((t) => t.tier).find((t) => (byTier[t]?.monthly?.max_students ?? 0) >= students) ?? "Enterprise";
  const recPlan = planFor(recommended);
  const recMonths = CYCLES.find((c) => c.key === recPlan?.billing_cycle)?.months || 1;
  const perMonth = recPlan ? recPlan.price_ngn / recMonths : 0;

  return (
    <>
      <Seo title="Pricing — GMIS" description="Simple GMIS plans priced by institution size, billed monthly, quarterly, every six months or yearly. GMIS takes no cut of student fees." path="/pricing" />
      <PageHero eyebrow="Pricing" title="Simple plans, priced by the size of your institution."
        lead="Choose a plan for your student and staff numbers. Pay monthly, or save with longer billing. Student fee payments go straight to your institution, and GMIS never takes a cut.">
        <div style={{ marginTop: 32 }} data-reveal>
          <div className="gm-toggle" role="tablist" aria-label="Billing cycle">
            {CYCLES.map((c) => (
              <button key={c.key} role="tab" aria-selected={cycle === c.key} className={cycle === c.key ? "on" : ""} onClick={() => setCycle(c.key)}>{c.label}</button>
            ))}
          </div>
        </div>
      </PageHero>

      <section className="gm-section tight" style={{ paddingTop: 0 }}>
        <div className="gm-wrap">
          <div className="gm-grid gm-g3" data-stagger style={{ alignItems: "stretch" }}>
            {TIERS.map(({ tier, blurb, popular }) => {
              const p = planFor(tier);
              if (!p) return null;
              const s = savingPct(tier, p);
              const fallback = p.billing_cycle !== cycle;
              return (
                <div key={tier} className={`gm-card gm-price gm-tilt ${popular ? "pop" : ""}`} data-reveal="flip" data-tilt-max="4">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <h3 className="gm-h3" style={{ margin: 0 }}>{tier}</h3>
                    {popular && <span className="gm-chip gold">Most popular</span>}
                  </div>
                  <p style={{ marginTop: 8 }}>{blurb}</p>
                  <div className="amt" key={`${tier}-${p.slug}`} style={{ animation: "gm-fade .4s var(--ease-out)" }}>{naira(p.price_ngn)}</div>
                  <div className="per">
                    per {PER[p.billing_cycle] ?? p.billing_cycle}
                    {s > 0 && <span className="gm-chip emerald" style={{ marginLeft: 8, height: 22 }}>Save {s}%</span>}
                  </div>
                  {fallback && <div className="per" style={{ marginTop: 6 }}>Billed {p.billing_cycle} on this plan</div>}
                  <Checks tone={popular ? "gold" : "emerald"} items={[
                    <span key="s">{limit(p.max_students, "students")}</span>,
                    <span key="l">{limit(p.max_lecturers, "lecturers and staff")}</span>,
                    "Own portal address and dedicated database",
                    "Student, lecturer, admin and parent portals",
                    "Online fee collection to your own account",
                    "Onboarding and data-migration support",
                  ]} />
                  <A href={tier === "Enterprise" ? "/contact" : "/register"} className={`gm-btn ${popular ? "primary" : "ghost"}`} style={{ width: "100%" }}>
                    {tier === "Enterprise" ? "Talk to us" : "Apply to onboard"} <Arrow />
                  </A>
                </div>
              );
            })}
          </div>
          <p className="gm-small gm-muted" style={{ marginTop: 20, textAlign: "center" }}>
            Prices in Nigerian naira. {live ? "Current published rates." : "Published rates."} *Enterprise capacity is agreed per institution. Module availability is confirmed during onboarding.
          </p>
        </div>
      </section>

      {/* Estimator */}
      <section className="gm-section canvas" id="calculator">
        <div className="gm-wrap">
          <div className="gm-split">
            <div>
              <SectionHead eyebrow="Estimate" title="What would GMIS cost your institution?"
                lead="Move the slider to your student population. We'll suggest the right plan and show the cost for your chosen billing cycle." />
              <label style={{ display: "block" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                  <span style={{ color: m.ink, fontWeight: 600 }}>Students on roll</span>
                  <span style={{ font: "700 32px/1 var(--font-display)", color: m.ink }}>{students.toLocaleString("en-NG")}{students >= 10000 ? "+" : ""}</span>
                </div>
                <input className="gm-range" type="range" min={50} max={10000} step={50} value={students}
                  onChange={(e) => setStudents(Number(e.target.value))} aria-label="Number of students" style={{ marginTop: 16 }} />
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: m.muted, marginTop: 6 }}><span>50</span><span>2,500</span><span>5,000</span><span>10,000+</span></div>
              </label>
              <div className="gm-toggle" style={{ marginTop: 24 }}>
                {CYCLES.map((c) => <button key={c.key} className={cycle === c.key ? "on" : ""} onClick={() => setCycle(c.key)}>{c.label}</button>)}
              </div>
            </div>
            <div className="gm-card gm-price pop" data-reveal="zoom" style={{ padding: 40 }}>
              <Eyebrow>Your estimate</Eyebrow>
              <div className="amt">{recPlan ? naira(recPlan.price_ngn) : "Talk to us"}</div>
              <div className="per">{recPlan ? `${recommended} plan · billed ${recPlan.billing_cycle}` : ""}</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 28 }}>
                <div><div className="per">Effective per month</div><div style={{ color: m.white, font: "700 22px/1.2 var(--font-display)" }}>{naira(perMonth)}</div></div>
                <div><div className="per">Per student, per month</div><div style={{ color: m.white, font: "700 22px/1.2 var(--font-display)" }}>{naira(perMonth / Math.max(students, 1))}</div></div>
              </div>
              <A href={recommended === "Enterprise" ? "/contact" : "/register"} className="gm-btn primary" style={{ width: "100%", marginTop: 32 }}>
                {recommended === "Enterprise" ? "Talk to us about Enterprise" : `Start with ${recommended}`} <Arrow />
              </A>
            </div>
          </div>
        </div>
      </section>

      {/* Comparison */}
      <section className="gm-section">
        <div className="gm-wrap">
          <SectionHead center eyebrow="Compare" title="Plans side by side." />
          <div className="gm-scroll-x" data-reveal>
            <table className="gm-compare">
              <thead><tr><th>Plan</th>{TIERS.map((t) => <th key={t.tier}>{t.tier}</th>)}</tr></thead>
              <tbody>
                <tr><td>Students</td>{TIERS.map((t) => <td key={t.tier}>{cap(byTier[t.tier]?.monthly?.max_students ?? 0)}</td>)}</tr>
                <tr><td>Lecturers and staff</td>{TIERS.map((t) => <td key={t.tier}>{cap(byTier[t.tier]?.monthly?.max_lecturers ?? 0)}</td>)}</tr>
                {CYCLES.map((c) => (
                  <tr key={c.key}><td>{c.label} billing</td>{TIERS.map((t) => {
                    const p = byTier[t.tier]?.[c.key];
                    return <td key={t.tier}>{p ? naira(p.price_ngn) : <span className="gm-muted">—</span>}</td>;
                  })}</tr>
                ))}
                {["Own portal and dedicated database", "Four role portals", "Online fee collection, no platform cut", "Onboarding and migration support"].map((f) => (
                  <tr key={f}><td>{f}</td>{TIERS.map((t) => <td key={t.tier}><Icon name="ui-check" size={18} color={m.emerald} /></td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="gm-section canvas">
        <div className="gm-wrap" style={{ maxWidth: 880 }}>
          <SectionHead center eyebrow="Pricing questions" title="Things institutions ask about pricing." />
          <Faq items={FAQ_PRICING} />
        </div>
      </section>
      <CTA title="Get a quote for your institution." lead="Tell us your size and structure, and we'll recommend a plan and walk you through onboarding." />
    </>
  );
}
