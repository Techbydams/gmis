# Babcock UMIS (openBaraza) — partial study

Status: partial. The session expired after the dashboard, so only the menu map and dashboard were read. No personal data is recorded here.

## Menu map
- Top bar: campus/programme label, "To Approve", Change Password, Log Out
- Dashboard: one static notice (register on desktop; 5 registration steps; fee-fraud warning). No widgets.
- School Info · Personal Details
- Academic Details: Semester Result · Unofficial Transcript (grid with Refresh/Export/Excel/PDF + column search) · Repeated Courses · Check Listing · Post Query
- Registration: Commence Registration · Select Courses · Select Meal Type · Select Residence · Worship Center · Selected Course List · Selected Timetable · Outstanding Courses · Submit Registration
- Finance: Finance Statement · Select Payments · Current Charges · Check Finance Status · Check Registration Status · Finance Clearance · Print Course Form · Pay for Previous Semester
- Online Exam (separate exam-registration page)

## Workflow, as the portal describes it
1. Course selection
2. Commence registration → meal → residence → worship centre → courses (in order)
3. Finance statement → select payments → current charges
4. Finance clearance and registration status are separate pages; the course form prints after clearance

## Takeaways for GMIS (university tier)
- **Must:** a single guided **registration wizard** with a progress bar and gating rules: courses → add-ons → fees → clearance → course form. It should replace roughly 17 scattered pages.
- **Must:** **finance clearance** as a computed status (all required fees paid) that unlocks the course form and exam registration.
- **Should:** configurable **registration add-ons** per institution (accommodation, meal plan, chaplaincy/worship, transport). Each can carry a fee item; none are hard-coded.
- **Should:** "Outstanding courses" (carry-overs/repeats) surfaced automatically during course selection.
- **Should:** a student **query/ticket** channel (Post Query) routed to the registry, with status tracking.
- **Could:** "pay for a previous period" (arrears) and a running **finance statement** with export.
- Avoid: desktop-only flows, static text instructions, flat 30-item menus.
