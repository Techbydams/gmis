# Study: University of Ilorin student portal (SchoolTry)

Read-only review of the live student portal (`portal.unilorin.edu.ng/student`), 2026-12-04, from one
signed-in first-year account. Only nav links and tabs were opened. Nothing was submitted, typed or changed.
No personal data is recorded here. Several areas were empty or closed for this account (registration
window closed, no elections, no hostel ballot), so some workflows come from the page's own wording.

## 1. Menu map

```
Sidebar (has a "Search navigation..." filter box at the top)
├── Home                          /student
├── Lectures (my timetable)       /student/lectures
├── Announcements                 /student/announcements
├── Course Management             /student/course
│   ├── Course Registration       /student/course
│   ├── Course Form               /student/course/course-form
│   ├── Extra Credit              /student/course/extra-credit-applications
│   └── Add/Drop                  /student/course/add-and-drop
├── SIWES (industrial placement)  /student/siwes
│   ├── Placement (courses)       /student/siwes
│   └── Placement Details         /student/siwes/placements
├── Suspension / Resumption       /student/study-suspension
├── Results                       /student/my-results
├── Rate Lecturer                 /student/rate-lecturer
├── Fees & Receipts               /student/fees
│   ├── School Fees               /student/fees
│   ├── Supplementary Fees        /student/fees/supplementary-fees
│   └── Receipts & Printouts      /student/fees/receipts-and-printouts
├── Invoices                      /student/invoices
├── Transactions Validation       /student/transaction-validation
├── On-Demand Clearance           /student/on-demand-clearance
├── Hostel Accommodations         /student/hostel-booking
├── Elections                     /student/elections
├── Tickets (helpdesk)            /student/tickets
├── LMS   (button, external app)
├── JobTry (button, "New" badge: vendor talent marketplace for paid projects)
└── CBT   (button, external computer-based test app)
Footer of sidebar: avatar, name, date, collapse button
Header: menu toggle, greeting + date, Downloads, Notifications (badge), Switch Lang ("En"), Settings
Hidden route: Profile /student/profile (reached from a dashboard quick action)
```

## 2. Feature inventory

| Area | Feature | What it shows / does | Notable details |
|---|---|---|---|
| Home | Dashboard | Greeting, identity card (faculty, department, programme, specialization, mode, status, level, session, semester), quick actions, announcements | Quick actions: Check Results, Course Registration, Pay School Fees, Download Receipts, View Profile. Clear empty state ("No announcements… check back later") |
| Lectures | My timetable | Classes for registered courses from published timetables; Day/Week views; "Add To Calendar" | Honest empty state: "timetable not published yet, N course(s) found, times appear once the timetable officer publishes" |
| Announcements | Feed | List of notices | "All Caught Up!" empty state |
| Courses | Course Registration | Session picker + registration panel | Window-gated: shows "Course registration has closed" outside the window |
| Courses | Course Form | Printable final registration form: header, student block, per-semester tables (S/N, code, title, credit units, status), semester totals, grand total | Status legend (C = Core, R = Required); declaration text; signature/date slots for student, level adviser, faculty officer; "Download Course Form" |
| Courses | Extra Credit | Table of applications to exceed the credit-unit load (session, semesters, options) | Search by credit unit, filters, export |
| Courses | Add/Drop | Change registration within an add/drop window | Gated: needs an active add/drop window AND an existing registration for that session; explains why it is unavailable |
| Placement | Placement courses | Table: course, title, unit, options | Placement is modelled as a credit-bearing course |
| Placement | Placement details | Table: S/N, course, organisation name, address, area, city, state/region, options | Search; one row per placement |
| Status | Suspension / Resumption | Explainer + "How it works", window card ("Suspend from <session>"), approval chain, required upload, "Start Application" | Chain: Level Adviser → Head of Department → Dean → Deputy VC Academic (approval). Supporting document (e.g. medical report) required |
| Results | Academic results | Overall performance (cumulative GPA, total credits, total semesters), per-semester cards (GPA, credits) | Download Results with scope: all sessions / specific session-semester(s) / "from the beginning up to…". Fee-gate message ("make a successful payment for the following fees") flashes while loading |
| Feedback | Rate Lecturer | Table: course code, questionnaire, lecturer name, action; session filter | Questionnaire per course-lecturer pair; empty until opened by the school |
| Fees | School fees | Table: session, allocated amount, total paid, payment status (e.g. Fully Paid), action | One row per session; part-payment implied by allocated vs paid |
| Fees | Supplementary fees | Table: fee, description, allocated, rebate, total paid, balance, action | Per-session picker; rebates are first-class |
| Fees | Receipts & printouts | Receipts per session | Empty state explains receipts appear after a payment |
| Fees | Invoices | Table: purpose, description, reference number, amount, date, status | Search by reference/purpose/gateway; filters; export |
| Fees | Transactions validation | Table: purpose, reference, service, amount, date, status, receipt | Lets students look up/verify a payment by reference (self-service reconciliation) |
| Clearance | On-demand clearance | Table: session, semester, criteria, status, reason, last updated | Each criterion has its own status + reason — student sees exactly what blocks them |
| Housing | Hostel booking | "Reserve a bed during balloting, then pay to confirm; block/room/bed assigned automatically"; tabs Available hostels / My reservation | "No ongoing balloting" state |
| Governance | Elections | Eligible elections only | Eligibility filtered server-side |
| Support | Tickets | Table: ticket number, title, priority, status, created date, actions; Create Ticket | Built-in helpdesk |
| Profile | Profile | Signature, bio data, contact, academic info, next of kin, bank details, national-ID fields, entrance-exam details | Very wide data capture incl. bank and national ID numbers in the student profile |
| Header | Downloads / Notifications / Language / Settings | Icon buttons with tooltips | Download centre for generated documents; language switch in header |

## 3. Workflows observed

**Course registration**
1. School opens a registration window per session. Outside it, the page says "closed" (no hidden failures).
2. Student registers courses (core/required/elective statuses; credit-unit limits).
3. Over-load needs an **Extra Credit application** (a request with approval, tracked in a table).
4. A **printable Course Form** with declaration and three signature slots (student, adviser, faculty officer) is the record of registration.
5. Later changes go through a separate **Add/Drop window**, only if a registration exists.

**Fees and payments**
- Fees are *allocated* per session (school fees) plus ad-hoc *supplementary fees* with rebates and balances.
- Each payment attempt creates an **invoice** with a reference and gateway; paid invoices produce **receipts**.
- **Transaction validation** lets a student look up a reference and confirm it was recorded — useful when a gateway took money but the portal did not update.
- **Payment gates**: results show a "pay the following fees to continue" gate; hostel allocation is confirmed only by payment.

**Results**
- Cumulative GPA, total credits and semester count up top; collapsible semester cards below.
- Download with flexible scope (all / chosen semesters / up to a point) — effectively a self-service statement of result.

**Industrial placement (SIWES)**
- Placement is a course with credit units; placement record holds organisation, address, area, city, region.
- Student-facing view is read-only tables; the school records/approves placements.

**Suspension / resumption of study**
- Windowed per session; application needs supporting documents; four-step approval chain with each step a "recommendation" until the final approver; a separate resumption request later.

**Lecturer rating**
- The school publishes questionnaires per course and lecturer per session; the student fills each one from an action button. (Not opened.)

**Clearance**
- "On-demand": the student sees a list of criteria per session/semester, each with status and reason.

## 4. What is good

- **Window-aware pages** that state *why* something is unavailable (registration closed, no add/drop window, no ballot, timetable not yet published).
- **Excellent empty states** with a next step ("appears once you make a payment", "times appear when the timetable officer publishes").
- **Printable course form** with declaration and approval signature slots — matches how registries actually work.
- **Transparent approval chains** shown before the student starts (suspension).
- **Self-service payment reconciliation** (transaction validation) cuts helpdesk load.
- **Clearance as a criteria checklist** with per-item status and reason.
- **Results download with scope** (cumulative up to a point) — a ready unofficial transcript.
- **Search box in the sidebar**, built-in **ticketing**, **Add to Calendar** from the timetable.
- Consistent page pattern: breadcrumb → tabs → session picker → table with search/filter/export/pagination.

## 5. Problems to avoid

- **Long flat sidebar (18 items)** with no grouping; fees are split across three top-level items (Fees, Invoices, Transactions Validation). Group into Academics / Money / Campus life / Help.
- **Inconsistent tab components**: some tabs were not clickable (overlay covered them) and only worked by URL.
- **Blank flashes while loading** (several pages render only header text, then content seconds later); "Performing operation… Please wait" on read-only tables; no skeletons.
- **Fee-gate message flashes on Results** before the real content — confusing and alarming.
- **Raw numbers without currency formatting or symbol context** in fee tables.
- **Desktop-style data tables** (7–8 columns, "Items per page: 100", "Showing 1 to 30 of 0 entries") — poor on phones; contradictory pager text in empty states.
- **Inconsistent table chrome**: some tables have search/filter/export, others only paging.
- **Profile over-collection**: bank account, national ID numbers and full address held in a student-visible profile. High risk if a session is hijacked.
- **Typos and mixed casing** ("Accomodations", "Transactions Validation", ALL-CAPS breadcrumbs).
- **Vendor up-sell in school navigation** (JobTry "New" badge) — dilutes the institution's brand.
- LMS and CBT are separate apps behind buttons — context switch, likely re-login.

## 6. Recommendations for GMIS (university tier)

Wording stays international: "industrial placement / internship", "fees", "student ID", "region",
"approval chain"; no country, exam board or currency names.

### Must
1. **Academic windows as a first-class concept** (registration, add/drop, suspension, housing ballot, evaluation), each with open/close dates; every gated screen says what is closed, why and when it reopens. GMIS has terms/sessions — add a generic `academic_windows` table.
2. **Course registration v2**: core/required/elective status, min/max credit load from the programme, over-load request with approval, add/drop window that requires an existing registration.
3. **Printable registration form** via `outputDocument()` with declaration and configurable signature slots (student, adviser, faculty officer). Escape every value.
4. **Results with scoped download** (all / chosen terms / cumulative up to) reusing the grading engine; label scales from the school's scale, not a fixed "/ 5.00".
5. **Payment ledger per student**: allocated vs paid vs balance, rebates/waivers, invoice per attempt, receipt per success. Format with `formatMoney` and the school's currency.
6. **Self-service payment lookup** by reference that re-runs `verify-payment` (rate-limited) to fix "paid but not reflected".
7. **Explicit fee gates** configurable per feature (results, registration, housing) with a clear, non-flashing message listing what is due and a pay button.
8. **Honest empty states and skeleton loaders** everywhere (no blank flashes, no fake pager text).
9. **Data minimisation**: keep bank and national-ID numbers out of the student profile UI; store only if the school needs them, server-side, masked, admin-only.

### Should
10. **Approval-chain engine** (configurable steps by role: adviser → head → dean → registrar) reused for suspension/resumption, over-load credits, placement approval and clearance; show the chain before the student applies.
11. **Leave of absence / suspension and resumption** requests with document upload (private bucket, ownership-scoped path).
12. **Industrial placement / internship module**: placement as a credit-bearing unit, organisation and supervisor details, logbook, supervisor assessment feeding the grading engine.
13. **Clearance checklist**: per-term criteria with status + reason (fees, library, department, housing), visible to student and guardian.
14. **Teaching evaluation**: per course-lecturer questionnaires opened in a window; anonymous to lecturers, aggregate reports to admins.
15. **Timetable "Add to calendar"** (ICS export) and Day/Week views; empty state names who publishes it.
16. **Grouped, searchable navigation** with a mobile bottom bar for the top 4–5 tasks; tables collapse to cards on phones.
17. **Helpdesk tickets** (number, title, priority, status) routed to the right office.

### Could
18. **Housing ballot**: reserve during ballot, pay to confirm, automatic room/bed assignment.
19. **Download centre** in the header for generated PDFs (forms, receipts, results).
20. **Built-in assessment / CBT and LMS** inside the same session rather than separate apps.
21. Elections filtered by eligibility (GMIS already has voting; add eligibility rules by level/faculty).
22. Dashboard identity card + quick actions that adapt to open windows ("Registration closes in 3 days").
