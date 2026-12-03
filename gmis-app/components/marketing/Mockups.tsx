// ============================================================
// GMIS — Product mockups for the marketing site
// HTML recreations of real GMIS screens. All names and figures
// are illustrative sample data and are labelled as such.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import type { Module } from "./content";

const Sample = () => <span className="gm-chip gm-sample">Sample data</span>;

function Side({ items, on, school = "Northbridge University" }: { items: [IconName, string][]; on: number; school?: string }) {
  return (
    <aside className="gm-app-side">
      <div className="brand"><i />{school.split(" ")[0]}</div>
      <ul>
        {items.map(([ic, l], i) => (
          <li key={l} className={i === on ? "on" : ""}><Icon name={ic} size={15} color={i === on ? m.blueDeep : m.muted} />{l}</li>
        ))}
      </ul>
    </aside>
  );
}

const STUDENT_NAV: [IconName, string][] = [
  ["nav-home", "Dashboard"], ["nav-results", "Results"], ["nav-courses", "Courses"], ["nav-timetable", "Timetable"],
  ["nav-payments", "Payments"], ["nav-attendance", "Attendance"], ["nav-clearance", "Clearance"], ["nav-ai", "AI Assistant"],
];
const ADMIN_NAV: [IconName, string][] = [
  ["nav-dashboard", "Dashboard"], ["nav-approvals", "Approvals"], ["nav-students", "Students"], ["nav-academic", "Academic"],
  ["academic-result", "Results"], ["nav-fees", "Fees"], ["nav-idcards", "ID cards"], ["nav-elections", "Elections"],
];

function Top({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="gm-app-top">
      <div><h5>{title}</h5>{sub && <div style={{ fontSize: 12, color: m.muted }}>{sub}</div>}</div>
      <div className="gm-app-search"><Icon name="ui-search" size={14} color={m.muted} />Search</div>
    </div>
  );
}

const Tile = ({ k, v, sub, tone = m.blue }: { k: string; v: string; sub?: string; tone?: string }) => (
  <div className="gm-tile"><div className="k">{k}</div><div className="v">{v}</div>{sub && <div style={{ fontSize: 12, color: tone, marginTop: 4, fontWeight: 600 }}>{sub}</div>}</div>
);

const Pill = ({ c, children }: { c: "emerald" | "gold" | "coral" | "blue" | "indigo"; children: ReactNode }) => (
  <span className={`gm-chip ${c}`} style={{ height: 22, fontSize: 11 }}>{children}</span>
);

// ── Student dashboard (hero product shot) ─────────────────
export function StudentDashboardMock() {
  return (
    <div className="gm-app" style={{ position: "relative" }}>
      <Sample />
      <Side items={STUDENT_NAV} on={0} />
      <div className="gm-app-main">
        <Top title="Good morning, Amara" sub="ND2 · Computer Science · 2025/2026 First Semester" />
        <div className="gm-tiles">
          <Tile k="CGPA" v="3.62" sub="▲ 0.14 this session" tone={m.emeraldInk} />
          <Tile k="Courses registered" v="8" sub="21 units" />
          <Tile k="Attendance" v="92%" sub="Above 75% minimum" tone={m.emeraldInk} />
          <Tile k="Fees balance" v="₦0" sub="Fully paid" tone={m.emeraldInk} />
        </div>
        <div className="gm-row2">
          <div className="gm-tile">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ color: m.ink }}>GPA by semester</strong><Pill c="blue">Live</Pill>
            </div>
            <div className="gm-spark" style={{ marginTop: 16 }}>
              {[48, 62, 58, 74, 70, 86].map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${i * 90}ms` }} />)}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: m.muted, marginTop: 8 }}>
              <span>ND1 · S1</span><span>ND1 · S2</span><span>ND2 · S1</span>
            </div>
          </div>
          <div className="gm-tile">
            <strong style={{ color: m.ink }}>Today</strong>
            <div className="gm-now"><b>NOW</b><div><div style={{ color: m.ink, fontWeight: 600 }}>COM 213 · Data Structures</div><div style={{ fontSize: 11 }}>LT2 · 10:00–12:00</div></div></div>
            <div className="gm-now"><b className="next">NEXT</b><div><div style={{ color: m.ink, fontWeight: 600 }}>STA 211 · Statistics II</div><div style={{ fontSize: 11 }}>Hall B · 13:00–14:00</div></div></div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Students / approvals ──────────────────────────────────
function StudentsMock() {
  const rows = [
    ["Chidinma Obi", "ND1 · Accountancy", "Pending"], ["Yusuf Bello", "ND1 · Computer Science", "Pending"],
    ["Grace Etim", "HND1 · Mass Comm.", "Approved"], ["Tobi Adeyemi", "ND1 · Estate Mgt.", "Pending"],
  ];
  return (
    <div className="gm-app" style={{ position: "relative" }}>
      <Sample />
      <Side items={ADMIN_NAV} on={1} school="Riverside Polytechnic" />
      <div className="gm-app-main">
        <Top title="Student approvals" sub="38 pending · new intake" />
        <div className="gm-tile" style={{ padding: 0, overflow: "auto" }}>
          <table className="gm-table">
            <thead><tr><th>Student</th><th>Programme</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map(([n, p, s]) => (
                <tr key={n}>
                  <td><strong>{n}</strong></td><td>{p}</td>
                  <td><Pill c={s === "Approved" ? "emerald" : "gold"}>{s}</Pill></td>
                  <td>{s === "Pending" && <span className="gm-chip blue" style={{ height: 24, fontSize: 11 }}>Approve</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="gm-tiles">
          <Tile k="Total students" v="4,812" /><Tile k="Pending" v="38" tone={m.goldInk} sub="Awaiting review" />
          <Tile k="Imported (CSV)" v="1,204" /><Tile k="Departments" v="24" />
        </div>
      </div>
    </div>
  );
}

// ── Results ───────────────────────────────────────────────
function ResultsMock() {
  const rows = [["COM 211", "Java Programming", 3, 71, "A"], ["COM 213", "Data Structures", 3, 64, "B"], ["STA 211", "Statistics II", 2, 58, "C"], ["GNS 201", "Communication in English", 2, 76, "A"], ["COM 215", "Systems Analysis", 3, 66, "B"]];
  const gc: Record<string, "emerald" | "blue" | "gold"> = { A: "emerald", B: "blue", C: "gold" };
  return (
    <div className="gm-app" style={{ position: "relative" }}>
      <Sample />
      <Side items={STUDENT_NAV} on={1} />
      <div className="gm-app-main">
        <Top title="Results · First Semester" sub="Released 14 Feb · 2025/2026" />
        <div className="gm-tile" style={{ padding: 0, overflow: "auto" }}>
          <table className="gm-table">
            <thead><tr><th>Code</th><th>Course</th><th>Units</th><th>Score</th><th>Grade</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={String(r[0])}><td><strong>{r[0]}</strong></td><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td><td><Pill c={gc[String(r[4])]}>{r[4]}</Pill></td></tr>
            ))}</tbody>
          </table>
        </div>
        <div className="gm-tiles">
          <Tile k="Semester GPA" v="3.85" tone={m.emeraldInk} sub="Upper credit" /><Tile k="CGPA" v="3.62" />
          <Tile k="Units passed" v="13 / 13" /><Tile k="Standing" v="Good" tone={m.emeraldInk} />
        </div>
      </div>
    </div>
  );
}

// ── Attendance (live QR) ──────────────────────────────────
function AttendanceMock() {
  const [n, setN] = useState(126);
  const [t, setT] = useState(14 * 60 + 32);
  useEffect(() => {
    const id = setInterval(() => { setN((x) => (x < 214 ? x + Math.ceil(Math.random() * 3) : x)); setT((x) => Math.max(0, x - 1)); }, 900);
    return () => clearInterval(id);
  }, []);
  const cells = Array.from({ length: 81 }, (_, i) => ((i * 37 + (i % 7) * 11) % 5 < 2) || [0, 8, 72].some((c) => Math.abs((i % 9) - (c % 9)) < 3 && Math.abs(Math.floor(i / 9) - Math.floor(c / 9)) < 3));
  return (
    <div className="gm-app" style={{ position: "relative", gridTemplateColumns: "1fr" }}>
      <Sample />
      <div className="gm-app-main">
        <Top title="COM 213 · Attendance session" sub="Lecturer view · LT2" />
        <div className="gm-row2">
          <div className="gm-tile" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <div style={{ position: "relative", width: 180, height: 180, padding: 12, borderRadius: 16, background: m.white, border: `1px solid ${m.line}` }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(9,1fr)", gap: 3, width: "100%", height: "100%" }}>
                {cells.map((on, i) => <i key={i} style={{ borderRadius: 3, background: on ? m.ink : "transparent" }} />)}
              </div>
              <span style={{ position: "absolute", left: 8, right: 8, height: 2, background: m.emerald, boxShadow: `0 0 12px ${m.emerald}`, animation: "gm-scan 2.4s ease-in-out infinite" }} />
            </div>
            <div style={{ font: `700 22px/1 var(--font-display)`, color: m.ink }}>{String(Math.floor(t / 60)).padStart(2, "0")}:{String(t % 60).padStart(2, "0")}</div>
            <div style={{ fontSize: 12, color: m.muted }}>Code expires automatically</div>
          </div>
          <div className="gm-tile">
            <div className="k">Checked in</div>
            <div className="v">{n} <span style={{ fontSize: 14, color: m.muted }}>/ 240</span></div>
            <div className="gm-bar" style={{ marginTop: 12 }}><i style={{ width: `${(n / 240) * 100}%`, transition: "width .6s" }} /></div>
            <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
              {["Device check passed", "Within lecture-hall radius", "One check-in per student"].map((x) => (
                <div key={x} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}><Icon name="status-success" size={14} color={m.emerald} />{x}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Fees ──────────────────────────────────────────────────
function FeesMock() {
  const rows = [["Amara Nwosu", "ND2", "₦185,000", "₦0", "Paid"], ["Kelechi Uzo", "ND1", "₦210,000", "₦60,000", "Part-paid"], ["Fatima Sani", "HND1", "₦240,000", "₦240,000", "Owing"], ["David Ojo", "ND2", "₦185,000", "₦0", "Paid"]];
  const c: Record<string, "emerald" | "gold" | "coral"> = { Paid: "emerald", "Part-paid": "gold", Owing: "coral" };
  return (
    <div className="gm-app" style={{ position: "relative" }}>
      <Sample />
      <Side items={ADMIN_NAV} on={5} school="Riverside Polytechnic" />
      <div className="gm-app-main">
        <Top title="School fees · 2025/2026" sub="Paid into the institution's Paystack account" />
        <div className="gm-tiles">
          <Tile k="Collected" v="₦184.2m" tone={m.emeraldInk} sub="via Paystack" /><Tile k="Outstanding" v="₦41.7m" tone={m.coral} sub="612 students" />
          <Tile k="Collection rate" v="82%" /><Tile k="Platform cut" v="₦0" tone={m.emeraldInk} sub="Always" />
        </div>
        <div className="gm-tile"><div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span>Collection progress</span><strong style={{ color: m.ink }}>82%</strong></div><div className="gm-bar" style={{ marginTop: 8 }}><i style={{ width: "82%" }} /></div></div>
        <div className="gm-tile" style={{ padding: 0, overflow: "auto" }}>
          <table className="gm-table">
            <thead><tr><th>Student</th><th>Level</th><th>Billed</th><th>Balance</th><th>Status</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r[0]}><td><strong>{r[0]}</strong></td><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td><td><Pill c={c[r[4]]}>{r[4]}</Pill></td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── Admin control centre ──────────────────────────────────
function AdminMock() {
  const toggles: [string, boolean][] = [["Results checker", true], ["QR attendance", true], ["Elections", true], ["Social feed", false], ["AI assistant", true]];
  return (
    <div className="gm-app" style={{ position: "relative" }}>
      <Sample />
      <Side items={ADMIN_NAV} on={0} school="Northbridge University" />
      <div className="gm-app-main">
        <Top title="Admin dashboard" sub="northbridge.gmis.app" />
        <div className="gm-tiles">
          <Tile k="Students" v="12,406" /><Tile k="Lecturers" v="614" /><Tile k="Active session" v="2025/26" sub="First semester" /><Tile k="Pending approvals" v="38" tone={m.goldInk} sub="Review now" />
        </div>
        <div className="gm-row2">
          <div className="gm-tile">
            <strong style={{ color: m.ink }}>Modules</strong>
            <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
              {toggles.map(([l, on]) => (
                <div key={l} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>{l}</span>
                  <span style={{ width: 34, height: 20, borderRadius: 99, background: on ? m.blue : m.canvasDeep, position: "relative", transition: "background .3s" }}>
                    <i style={{ position: "absolute", top: 2, left: on ? 16 : 2, width: 16, height: 16, borderRadius: 99, background: m.white, boxShadow: `0 1px 3px ${m.lineStrong}` }} />
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="gm-tile">
            <strong style={{ color: m.ink }}>Roles</strong>
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              {([["user-student", "Students", m.blue], ["user-lecturer", "Lecturers", m.emerald], ["user-admin", "Administrators", m.gold], ["user-parent", "Parents", m.coral]] as [IconName, string, string][]).map(([ic, l, c]) => (
                <div key={l} style={{ display: "flex", gap: 8, alignItems: "center" }}><Icon name={ic} size={15} color={c} />{l}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Communication ─────────────────────────────────────────
function CommsMock() {
  const cands = [["Candidate A", 46], ["Candidate B", 38], ["Candidate C", 16]] as const;
  return (
    <div className="gm-app" style={{ position: "relative", gridTemplateColumns: "1fr" }}>
      <Sample />
      <div className="gm-app-main">
        <Top title="Campus" sub="News · Elections · Calendar" />
        <div className="gm-row2">
          <div className="gm-tile">
            <Pill c="indigo">Official news</Pill>
            <div style={{ color: m.ink, fontWeight: 700, marginTop: 8, fontSize: 15 }}>Second-semester registration opens Monday</div>
            <div style={{ marginTop: 6 }}>Registration closes in two weeks. Late registration attracts a penalty.</div>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}><Pill c="blue">All students</Pill><Pill c="emerald">Notified</Pill></div>
          </div>
          <div className="gm-tile">
            <div style={{ display: "flex", justifyContent: "space-between" }}><strong style={{ color: m.ink }}>SUG President</strong><Pill c="emerald">Voting open</Pill></div>
            <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
              {cands.map(([n, p]) => (
                <div key={n}><div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span>{n}</span><strong style={{ color: m.ink }}>{p}%</strong></div><div className="gm-bar" style={{ marginTop: 4 }}><i style={{ width: `${p}%` }} /></div></div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── AI assistant ──────────────────────────────────────────
function AIMock() {
  return (
    <div className="gm-app" style={{ position: "relative", gridTemplateColumns: "1fr" }}>
      <Sample />
      <div className="gm-app-main">
        <Top title="AI Academic Assistant" />
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ justifySelf: "end", maxWidth: "80%", padding: "10px 14px", borderRadius: "16px 16px 4px 16px", background: m.blue, color: m.white }}>Explain the second law of thermodynamics simply, with an example.</div>
          <div className="gm-tile" style={{ maxWidth: "88%", borderRadius: "16px 16px 16px 4px" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", color: m.indigo, fontWeight: 600, fontSize: 12 }}><Icon name="mk-sparkles" size={14} color={m.indigo} />Assistant</div>
            <div style={{ marginTop: 6 }}>Heat flows on its own from hot to cold, never the reverse. Think of a cup of tea cooling in a room: the tea loses heat to the air, and without work the air never heats the tea back up…</div>
            <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}><Pill c="indigo">Show a worked problem</Pill><Pill c="blue">Quiz me</Pill></div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MockFor({ kind }: { kind: Module["mock"] }) {
  switch (kind) {
    case "students": return <StudentsMock />;
    case "results": return <ResultsMock />;
    case "attendance": return <AttendanceMock />;
    case "fees": return <FeesMock />;
    case "admin": return <AdminMock />;
    case "comms": return <CommsMock />;
    case "ai": return <AIMock />;
  }
}

// ── Phone ─────────────────────────────────────────────────
export function PhoneMock({ variant = "student" }: { variant?: "student" | "parent" | "lecturer" }) {
  const title = variant === "parent" ? "Hi, Mrs Nwosu" : variant === "lecturer" ? "Good morning, Dr Bello" : "Hi, Amara";
  return (
    <div className="gm-phone">
      <div className="gm-phone-in">
        <div className="gm-phone-notch" />
        <div className="gm-phone-body">
          <div style={{ fontSize: 11, color: m.muted }}>{variant === "parent" ? "Parent · Northbridge" : "Northbridge University"}</div>
          <div style={{ font: "700 20px/1.2 var(--font-display)", color: m.ink }}>{title}</div>
          <div style={{ borderRadius: 18, padding: 16, color: m.white, background: `linear-gradient(135deg, ${m.blue}, ${m.indigo})` }}>
            <div style={{ fontSize: 11, opacity: 0.85 }}>{variant === "lecturer" ? "Attendance session" : "Current CGPA"}</div>
            <div style={{ font: "700 30px/1.1 var(--font-display)" }}>{variant === "lecturer" ? "182 / 190" : "3.62"}</div>
            <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>{variant === "lecturer" ? "COM 213 · closes in 06:12" : "Upper credit · ND2"}</div>
          </div>
          {(variant === "lecturer"
            ? [["nav-courses", "My courses", "4 this semester"], ["academic-result", "Score entry", "2 courses pending"], ["nav-handouts", "Handouts", "3 shared"]]
            : variant === "parent"
            ? [["nav-payments", "Fees", "Fully paid"], ["nav-attendance", "Attendance", "92% this term"], ["nav-calendar", "Next event", "Mid-term break · Fri"]]
            : [["nav-results", "Results released", "First semester · tap to view"], ["nav-payments", "Fees", "₦0 balance"], ["nav-timetable", "Up next", "STA 211 · 13:00 · Hall B"]]
          ).map(([ic, a, b]) => (
            <div key={a} className="gm-tile" style={{ display: "flex", gap: 12, alignItems: "center", padding: 12 }}>
              <span className="gm-ico blue" style={{ width: 34, height: 34 }}><Icon name={ic as IconName} size={16} color={m.blue} /></span>
              <div><div style={{ color: m.ink, fontWeight: 600 }}>{a}</div><div style={{ fontSize: 11, color: m.muted }}>{b}</div></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
