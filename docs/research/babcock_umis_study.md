# Babcock UMIS (openBaraza): student portal study

Status: complete for the student role (read-only pass, 2026-12-04). We read 20 student pages. We did not open the pages that change state: Commence Registration, Submit Registration, Pay Previous Semester, Post Query and Change Password. The registration window was closed for this account, so several registration pages showed empty grids. We recorded their column headers only.
**This study records no personal data.** It captures only structure, columns, actions and rules.

Platform: openBaraza (Dew CIS Solutions), a generic Java/JSP ERP. Each student page is `a_students.jsp?view=N:0`. Almost every page uses the same generic data grid.

## Menu map
- Top bar: campus/programme label, "To Approve", Change Password, Log Out
- Dashboard: one static notice (register on desktop; 5 registration steps; fee-fraud warning). No widgets.
- School Info · Personal Details
- Academic Details: Semester Result · Unofficial Transcript (grid with Refresh/Export/Excel/PDF + column search) · Repeated Courses · Check Listing · Post Query
- Registration: Commence Registration · Select Courses · Select Meal Type · Select Residence · Worship Center · Selected Course List · Selected Timetable · Outstanding Courses · Submit Registration
- Finance: Finance Statement · Select Payments · Current Charges · Check Finance Status · Check Registration Status · Finance Clearance · Print Course Form · Pay for Previous Semester
- Online Exam (separate exam-registration page)

## The generic grid (shared by roughly 90% of pages)
Every list page has the same chrome:
- Title, with sub-tabs in some cases (e.g. "Select Courses | Other Non Departmental Courses", "Selected Timetable | Full Timetable", "Print Course Form | Print Previous Course Forms").
- A toolbar with **Refresh · Export · Excel · Pdf**.
- Column headers, a pager ("Page x of y", rows per page 10–200, "View 1 - n of n").
- A **search builder** under the grid: pick a column and an operator (contains, case-sensitive contains, =, >, <, ≤, ≥), combine with And/Or, then Search.
- Action pages add a "Select" column with an "Action" button; Selected Course List has "Apply to Drop".
- An empty page shows "No records to view", or nothing at all. There is no explanation of *why* (for example, that the registration window is closed).

## Feature inventory

| Area | Feature | What it shows / does | Notable details |
|------|---------|----------------------|-----------------|
| Home | Dashboard | Static notice text | No live status, balance, deadlines or next step |
| Info | School Info | Faculties/schools: code + name | ~16 rows; a full ERP grid with export, used for a reference list |
| Info | Personal Details | Key–value form: ID no., name, programme, department, entry level, current level, religion, denomination, gender, marital status, nationality, address, town, country, probation flag, off-campus flag, school/department codes, finance account no., payment-card number, email | Read-only. **Shows a payment-card number and religion/denomination in plain text.** A "GO" button with no clear purpose |
| Academic | Semester Result | One row per period: period code (`YYYY/YYYY.n`, n = 1, 2, 3 incl. a summer term), level, hours, GPA, cumulative hours, CGPA | No per-course breakdown on this grid; periods with no registration still list with a carried-forward CGPA |
| Academic | Unofficial Transcript | One row (ID, name, degree level, degree, programme) → select to print | The transcript is a print action behind a single-row grid |
| Academic | Repeated Courses | Same one-row grid → print repeated-courses report | Same pattern |
| Academic | Check Listing | Full degree audit: every course in the curriculum with year, code, title, hours, **Passed Y/N**, Elective Y/N | Useful degree-progress audit, but shown as a flat table with no totals or % complete |
| Academic | Outstanding Courses | Failed or not-yet-taken curriculum courses: year, code, title, hours, **Prerequisite passed Y/N**, Elective | Feeds course selection; checks prerequisites |
| Registration | Select Courses | Courses on offer: year, code, title, instructor, option, credit hours, "No GPA" flag | A second tab for courses from other departments; empty when the window is closed |
| Registration | Select Meal Type | 5 options with descriptions (off campus, and meal-plan combinations) | "Off campus" needs dean approval: an approval workflow attached to a choice |
| Registration | Residence Selection | Hall, capacity, **available space**, min/max level | Eligibility depends on study level; live capacity |
| Registration | Worship Center | Centre, location, leader, **space left** | Capacity **goes negative** (over-allocation is visible to students) |
| Registration | Selected Course List | The student's chosen courses + selection date | Drop is a request ("Apply to Drop"), not an instant change |
| Registration | Selected Timetable | Start/end, day columns Mo–Su, lab flags, course, instructor, venue, location, building | A second tab shows the full timetable; it is a table, not a calendar |
| Finance | Finance Statement | Ledger for a date range: date, journal, number, reference, description, debit, credit, running balance, opening balance | A separate page (`a_statement.jsp`) with a different layout |
| Finance | Select Payment | A payment-plan choice (e.g. "pay this period only") | Picks the plan before paying |
| Finance | Finance Status / Registration Status / Finance Clearance / Print Course Form | Each is a separate page that is blank when there is no active registration | Print Course Form has a "previous forms" tab (history) |

## Registration + finance workflow (as implied by the pages)
1. **Commence registration** opens a registration record for the current period. The window is controlled by the institution.
2. **Choose add-ons** in order: meal plan → residence (level-eligible, capacity-limited) → worship centre (capacity-limited). Off-campus status needs a dean's approval.
3. **Select courses.** Offered courses plus outstanding/repeat courses (prerequisites checked), with an optional tab for courses from other departments. Some courses are flagged "No GPA" (they don't count toward the GPA).
4. **Review** the Selected Course List and Selected Timetable. Drops are *requests*.
5. **Finance:** pick a payment plan → current charges (generated from the course load and add-ons) → pay. Arrears are paid separately ("Pay for previous semester").
6. **Clearance gates:** Finance Status → Finance Clearance → Registration Status (approval by the adviser or registry, shown under the "To Approve" top-bar item) → **Print Course Form**.
7. Exam registration is a separate module. Presumably it requires the same clearance.

Gating rules seen or implied:
- A registration window (pages are empty outside it).
- Residence eligibility by min/max study level, and capacity counts.
- Prerequisite checks on outstanding courses.
- Approval needed for off-campus status and for course drops.
- The course form prints only after finance clearance plus registration approval.
- Probation and off-campus flags on the student record affect what is offered.

## UX problems to avoid
1. **Over 20 separate pages for one task.** Registration and finance are split across about 17 menu items. The student has to know the order, and the dashboard explains it in prose.
2. **No status anywhere.** The dashboard shows no registration step, balance, clearance state or deadline. The status pages are blank instead of saying "Not started" or "Window closed".
3. **An admin data grid for students.** Export/Excel/PDF and a SQL-style search builder sit on a one-row personal page or a five-item meal list.
4. **Empty states with no reason**, e.g. "No records to view" or a blank page with only a footer.
5. **Over-capacity visible as negative numbers** (−12 seats left). Capacity is not enforced, or the display is not clamped.
6. **Sensitive data on display:** a full payment-card number, religion and denomination on the profile page, with no masking.
7. **Results without drill-down.** Period GPA rows don't link to the courses and grades behind them. The transcript and repeat reports are hidden behind a print button.
8. **The degree audit is a raw list.** There are no credit totals, no % complete and no grouping by year or requirement.
9. **The timetable is a table** with Mo–Su columns, not a weekly calendar view. There is no clash warning.
10. **Desktop-only.** The portal tells students to register on a computer.
11. **Inconsistent terms and typos** ("Instuctor", "Breafast") and mixed date formats in the statement.

## Recommendations for the GMIS university tier
Wording is international: "period" means semester, term or trimester, depending on `lib/terminology.ts`. Use "fees", "add-on" and "student ID", and format money with `formatMoney`.

**Must**
- **A registration wizard with a progress tracker.** Steps: open window → add-ons → courses → review → fees → clearance → course form. Each step is one screen with status chips (Not started / In progress / Awaiting approval / Done / Blocked: reason). It replaces the scattered pages.
- **Registration windows** per period and stage, set by the admin (open/close dates, late-registration fee, per-level overrides). Every gated screen states the reason it is closed.
- **Computed finance clearance.** Clearance holds when the required fee items for the period are paid (via `verify-payment` / `review_bank_transfer`). It unlocks the course form and exam eligibility, and is never a manual flag the client can set.
- **A course-selection engine** with server-side rules: credit-load min/max per level, prerequisites, carry-over/repeat courses offered first, clash detection against the timetable, and capacity per section. It runs as a `SECURITY DEFINER` RPC.
- **A dashboard status card:** the current registration step, the next action, outstanding balance, clearance state and deadlines.
- **Results drill-down:** period → courses → grade/points, with period GPA and CGPA from the grading engine. The scale label follows the institution's scale.
- **Privacy:** never show full payment-card or account numbers (mask them). Treat religion and denomination as optional sensitive fields that only the admin can see.

**Should**
- **Configurable registration add-ons** per institution: accommodation (capacity, level/gender eligibility), meal plans, a chaplaincy/worship group, transport, clubs. Each can carry a fee item and an approval requirement. Capacity is enforced on the server, never shown as negative.
- **A degree audit** ("Programme progress"): requirements grouped by year or category, credits earned vs required, % complete, outstanding and elective counts.
- **An add/drop workflow** with deadlines, adviser approval and an audit trail. Drop requests show their status.
- **Adviser/registry approval queue** (the "To Approve" equivalent) for lecturers and admins: bulk approve, comment, return to the student.
- **A finance statement** as a ledger (opening balance, charges, payments, running balance) with a date filter and PDF export through `outputDocument()`.
- **Payment plans** (full / per period / instalments) chosen before checkout, plus a separate arrears payment.
- **A course form PDF** with a QR verification code, and the history of previous forms.
- **A weekly calendar timetable** built from the selected sections, with venue and building.

**Could**
- Unofficial transcript and repeated-course reports as on-screen views with export, not print-only.
- **A student query/ticket channel** routed to the registry or bursary, with status tracking.
- "No GPA" / audit-only course flag in the curriculum.
- Off-campus or residence-change requests as an approval workflow.
- Export buttons only on staff screens. Students get "Download PDF" where it makes sense.
- A mobile-first registration flow, so students don't need a desktop.
