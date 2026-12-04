// ============================================================
// GMIS — Reusable marketing sections
// Role prism (3D), architecture stack (exploded isometric),
// module + solution grids, onboarding steps, live plan data.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { supabase } from "@/lib/supabase";
import { A, Arrow, Ico, Checks, Photo, toneColor } from "./Site";
import { SOLUTION_MEDIA } from "./media";
import { PhoneMock, MockFor } from "./Mockups";
import { MODULES, SOLUTIONS, ROLES, type Module, type Solution } from "./content";

// ── Live subscription plans (platform DB, anon-readable) ───
export type Plan = { name: string; slug: string; billing_cycle: string; price_ngn: number; max_students: number; max_lecturers: number; description: string | null };

// Snapshot of public.subscription_plans, used until the live fetch returns
// (and if it fails). Keep in sync with the platform database.
export const PLAN_SNAPSHOT: Plan[] = [
  ["Starter", "monthly", 15000, 300, 20], ["Starter", "quarterly", 40000, 300, 20], ["Starter", "biannual", 75000, 300, 20], ["Starter", "yearly", 120000, 300, 20],
  ["Pro", "monthly", 35000, 2000, 100], ["Pro", "quarterly", 95000, 2000, 100], ["Pro", "biannual", 175000, 2000, 100], ["Pro", "yearly", 300000, 2000, 100],
  ["Enterprise", "monthly", 80000, 9999, 500], ["Enterprise", "yearly", 750000, 9999, 500],
].map(([n, c, p, s, l]) => ({ name: `${n} ${String(c)[0].toUpperCase()}${String(c).slice(1)}`, slug: `${String(n).toLowerCase()}-${c}`, billing_cycle: String(c), price_ngn: Number(p), max_students: Number(s), max_lecturers: Number(l), description: null }));

export function usePlans() {
  const [plans, setPlans] = useState<Plan[]>(PLAN_SNAPSHOT);
  const [live, setLive] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.from("subscription_plans")
      .select("name,slug,billing_cycle,price_ngn,max_students,max_lecturers,description")
      .eq("is_active", true).order("price_ngn")
      .then(({ data, error }) => {
        if (!alive || error || !data?.length) return;
        setPlans(data.map((p: any) => ({ ...p, price_ngn: Number(p.price_ngn) })));
        setLive(true);
      });
    return () => { alive = false; };
  }, []);
  return { plans, live };
}

export const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

// ── Module grid ────────────────────────────────────────────
export function ModuleGrid({ items = MODULES }: { items?: Module[] }) {
  return (
    <div className="gm-grid gm-g3" data-stagger>
      {items.map((x) => (
        <A key={x.slug} href={`/features/${x.slug}`} className="gm-card gm-tilt" data-reveal="flip" data-tilt-max="6">
          <div className="pop"><Ico name={x.icon} tone={x.tone} /></div>
          <h3 className="gm-h3">{x.name}</h3>
          <p className="gm-muted">{x.tagline}</p>
          <ul style={{ marginTop: 20, display: "grid", gap: 8 }}>
            {x.capabilities.slice(0, 3).map((c) => (
              <li key={c.title} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                <Icon name="ui-check" size={14} color={toneColor[x.tone]} />{c.title}
              </li>
            ))}
          </ul>
          <span className="gm-link" style={{ marginTop: 24 }}>Explore module <Arrow /></span>
        </A>
      ))}
    </div>
  );
}

// ── Solution grid ──────────────────────────────────────────
export function SolutionGrid({ items = SOLUTIONS }: { items?: Solution[] }) {
  return (
    <div className="gm-grid gm-g3" data-stagger>
      {items.map((s) => (
        <A key={s.slug} href={`/solutions/${s.slug}`} className="gm-card glass gm-tilt" data-reveal>
          {SOLUTION_MEDIA[s.slug] && <Photo media={SOLUTION_MEDIA[s.slug]} tone={s.tone} ratio="16 / 9" reveal={false} sizes="(max-width: 760px) 100vw, (max-width: 1100px) 50vw, 380px" />}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <Ico name={s.icon} tone={s.tone} />
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
              {s.stages.map((st) => <span key={st} className="gm-chip">{st}</span>)}
            </div>
          </div>
          <h3 className="gm-h3">{s.name}</h3>
          <p className="gm-muted">{s.headline}</p>
          <span className="gm-link" style={{ marginTop: 20 }}>See how it fits <Arrow /></span>
        </A>
      ))}
    </div>
  );
}

// ── Role prism: 4 faces of a rotating 3D prism ─────────────
export function RolePrism() {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => setI((x) => (x + 1) % ROLES.length), 5200);
    return () => clearInterval(id);
  }, [auto]);
  const faces = ROLES.map((r, idx) => {
    const variant = r.slug === "parents" ? "parent" : r.slug === "lecturers" ? "lecturer" : "student";
    return (
      <div key={r.slug} className="gm-face gm-glass" style={{ transform: `rotateY(${idx * 90}deg) translateZ(var(--half))` }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 24, height: "100%", alignItems: "center" }}>
          <div>
            <Ico name={r.icon} tone={r.tone} />
            <h3 className="gm-h3" style={{ marginTop: 16 }}>{r.headline}</h3>
            <div style={{ marginTop: 16 }}><Checks items={r.can.slice(0, 4).map((c) => c.title)} tone={r.tone} /></div>
            <A href={`/for/${r.slug}`} className="gm-link" style={{ marginTop: 20 }}>For {r.name.toLowerCase()} <Arrow /></A>
          </div>
          <div className="gm-prism-phone" style={{ transform: "scale(.72)", transformOrigin: "center", margin: "-80px -40px" }}>
            {r.slug === "administrators" ? <div style={{ width: 300 }}><MockFor kind="admin" /></div> : <PhoneMock variant={variant} />}
          </div>
        </div>
      </div>
    );
  });
  return (
    <div className="gm-roles">
      <div className="gm-role-tabs" role="tablist">
        {ROLES.map((r, idx) => (
          <button key={r.slug} role="tab" aria-selected={i === idx} className={`gm-role-tab ${i === idx ? "on" : ""}`} onClick={() => { setI(idx); setAuto(false); }}>
            <Ico name={r.icon} tone={r.tone} size={20} />
            <span><strong>{r.name}</strong><span>{r.intro.split(".")[0]}.</span></span>
          </button>
        ))}
      </div>
      <PrismStage index={i}>{faces}</PrismStage>
    </div>
  );
}

function PrismStage({ index, children }: { index: number; children: React.ReactNode }) {
  const [w, setW] = useState(640);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return (
    <div className="gm-prism-wrap" ref={setEl} data-reveal="zoom" style={{ ["--half" as any]: `${w / 2}px` }}>
      <div className="gm-prism" style={{ transform: `translateZ(calc(var(--half) * -1)) rotateY(${index * -90}deg)` }}>
        {children}
      </div>
    </div>
  );
}

// ── Architecture: each institution, its own stack ──────────
export function ArchitectureStack() {
  const schools = [
    { name: "Northbridge University", host: "northbridge.gmis.app" },
    { name: "Riverside Polytechnic", host: "riverside.gmis.app" },
    { name: "Crestview College", host: "crestview.gmis.app" },
  ];
  const layers = ["Own database", "Auth & roles", "Files & records", "Portal & apps"];
  return (
    <div data-explode>
      <div className="gm-iso-wrap">
        {schools.map((s) => (
          <div key={s.host}>
            <div className="gm-iso">
              {layers.map((l, i) => (
                <div key={l} className={`gm-layer ${i === 0 ? "db" : ""}`} style={{ ["--z" as any]: i * 46 }}>
                  <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <Icon name={i === 0 ? "mk-server" : i === 1 ? "mk-key" : i === 2 ? "content-file" : "mk-desktop"} size={16} color={i === 0 ? m.white : m.blue} />
                    {l}
                  </span>
                </div>
              ))}
            </div>
            <div className="gm-iso-label">{s.name}<small>{s.host}</small></div>
          </div>
        ))}
      </div>
      <p className="gm-small gm-muted gm-center" style={{ textAlign: "center" }}>Illustrative institutions. Every real institution gets the same isolated stack.</p>
    </div>
  );
}

// ── Onboarding steps ───────────────────────────────────────
export function OnboardSteps() {
  const steps = [
    { t: "Apply", d: "Submit your institution's details and registration documents at gmis.app/register." },
    { t: "Review & approval", d: "Our team verifies your institution and approves the application." },
    { t: "Portal provisioned", d: "Your own portal and dedicated database are created, using the academic template for your institution type." },
    { t: "Configure & go live", d: "Set your sessions, grading and fees, import your people, and open the portal." },
  ];
  return (
    <div className="gm-steps" data-stagger>
      {steps.map((s, i) => (
        <div key={s.t} className="gm-step" data-reveal>
          <div className="gm-step-n">0{i + 1}</div>
          <h3>{s.t}</h3>
          <p className="gm-muted">{s.d}</p>
        </div>
      ))}
    </div>
  );
}
