// ============================================================
// GMIS — Marketing site content
// Single source for every public page. Claims here must match
// what GMIS actually ships: anything not yet built is flagged
// with `soon: true` and rendered with a "Coming soon" badge.
// No invented testimonials, customer logos or usage statistics.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import type { IconName } from "@/components/ui/Icon";

export type Tone = "blue" | "indigo" | "gold" | "emerald" | "coral";

export const CONTACT = {
  email:     "info@gmis.app",
  whatsapp:  "+234 815 301 8986",
  waLink:    "https://wa.me/2348153018986",
};

// ── Modules (features/[slug]) ──────────────────────────────
export type Capability = { title: string; desc: string; soon?: boolean };
export type Module = {
  slug: string; name: string; short: string; icon: IconName; tone: Tone;
  tagline: string; summary: string; problem: string;
  capabilities: Capability[];
  benefits: string[];
  how: { title: string; desc: string }[];
  example: { title: string; body: string };
  mock: "students" | "results" | "attendance" | "fees" | "admin" | "comms" | "ai";
};

export const MODULES: Module[] = [
  {
    slug: "student-management", name: "Student Management", short: "Records, admission and registration",
    icon: "nav-students", tone: "blue", mock: "students",
    tagline: "One trusted record for every learner, from admission to graduation.",
    summary: "GMIS keeps every student's profile, faculty or class placement, course registrations and academic history in a single record that the registry, lecturers, the student and their parent all read from.",
    problem: "Most institutions keep student data in several places: admission files, departmental spreadsheets and exam-office registers. They drift apart, and every term someone spends days reconciling them.",
    capabilities: [
      { title: "Self-registration with approval", desc: "Students sign up on their institution's own portal with their matric or admission number. Nobody gets in until an administrator approves them." },
      { title: "Bulk import from CSV", desc: "Move existing registers in at once. Upload students, lecturers and courses from a spreadsheet instead of retyping them." },
      { title: "Complete student profiles", desc: "Bio-data, programme, level or class, contact details, passport photo and linked parent, all on one profile." },
      { title: "Faculty, department and class placement", desc: "Students are placed in your actual academic structure: faculties and departments for tertiary, arms and classes for schools." },
      { title: "Course registration", desc: "Students register courses each semester inside a window the administrator opens and closes, and can print the course form." },
      { title: "Academic history and transcript", desc: "Every released result builds up into a running academic history that the student can view as a transcript." },
      { title: "Digital ID cards", desc: "Generate student ID cards from profile data, ready to print." },
      { title: "Clearance", desc: "Library, hostel, laboratory and fee clearance tracked digitally instead of with a paper form passed around offices." },
    ],
    benefits: [
      "One source of truth shared by registry, departments and exam office",
      "Fewer admission errors because students enter their own details",
      "Hundreds of existing records onboarded in one upload",
      "Parents see the same record the institution sees",
    ],
    how: [
      { title: "Import or invite", desc: "Upload your current register as CSV, or share the portal link so students can self-register." },
      { title: "Review and approve", desc: "The approvals queue shows every pending sign-up with its details. Approve or reject in one click." },
      { title: "Place and register", desc: "Approved students sit in their faculty, department and level, and register courses when the window opens." },
      { title: "Records grow automatically", desc: "Results, payments, attendance and clearance attach to the same profile as the session goes on." },
    ],
    example: { title: "A new session intake", body: "At resumption, a polytechnic shares its portal link with 1,200 newly admitted ND1 students. Students register themselves with their admission numbers. The admissions officer works through the approvals queue in an afternoon, and by Monday every approved student can register courses, with no data re-keyed by staff." },
  },
  {
    slug: "academic-management", name: "Academic Management", short: "Courses, grading and results",
    icon: "nav-academic", tone: "indigo", mock: "results",
    tagline: "From course allocation to released results, with no spreadsheet in between.",
    summary: "Set up your academic structure once: sessions, semesters or terms, courses and grading. GMIS then carries every score from the lecturer's entry to the student's result, computing grades, GPA and CGPA on the way.",
    problem: "Results usually move as spreadsheets from lecturer to HOD to exam office. Every hand-off risks a typo, a lost file or a formula error, and students wait weeks for something that should take days.",
    capabilities: [
      { title: "Academic structure templates", desc: "Faculties, departments, programmes and levels for tertiary, or stages and classes for schools, configured to match your institution." },
      { title: "Sessions and semesters", desc: "Create academic sessions, set the current semester or term, and keep every record attached to the right period." },
      { title: "Course creation and allocation", desc: "Create courses with units and assign them to lecturers, who see only the courses they teach." },
      { title: "Score entry by matric number", desc: "Lecturers enter CA and exam scores per course, then submit and lock them to prevent later edits." },
      { title: "Configurable grading scales", desc: "Define grade bands and grade points for your institution, so results compute your way." },
      { title: "Controlled result release", desc: "Administrators review submitted results and release them when ready. Students see them the moment they are released." },
      { title: "GPA and CGPA computation", desc: "Grades, GPA and CGPA are calculated automatically from released results." },
      { title: "GPA simulator for students", desc: "Students can try hypothetical scores to plan the grades they need." },
      { title: "Timetables", desc: "Lecture timetables with venues. Students see what is on now and what is next." },
      { title: "Examination scheduling", desc: "Dedicated exam timetables and seating plans.", soon: true },
    ],
    benefits: [
      "Scores move from lecturer to student without spreadsheet hand-offs",
      "Locked submissions protect the integrity of results",
      "Results are published in days, not weeks",
      "Academic performance can be tracked across sessions",
    ],
    how: [
      { title: "Configure the structure", desc: "Choose a template for your institution type, then set your sessions, courses and grading scale." },
      { title: "Allocate courses", desc: "Assign each course to its lecturer. Students who register it appear on that lecturer's list." },
      { title: "Lecturers submit scores", desc: "CA and exam scores are entered against each registered student, then submitted and locked." },
      { title: "Release results", desc: "The exam office reviews and releases results. GPA and CGPA update instantly for every student." },
    ],
    example: { title: "First-semester results, released on time", body: "Each lecturer in a College of Education enters scores for their courses within a week of the exams ending. The exam officer checks the department's submissions in one view, releases them on Friday, and students open their results with calculated GPA on their phones that evening." },
  },
  {
    slug: "attendance", name: "Attendance Management", short: "QR check-in with anti-proxy safeguards",
    icon: "nav-attendance", tone: "emerald", mock: "attendance",
    tagline: "Attendance that is quick to take and hard to fake.",
    summary: "Lecturers open a time-limited QR session for a class, and students scan it with their own phone to check in. Location and device checks make proxy attendance difficult, and every record lands on the course register automatically.",
    problem: "Paper registers are slow to pass around large classes, easy to sign for a friend, and almost never analysed. By the time someone notices a student is not attending, the semester is over.",
    capabilities: [
      { title: "QR attendance sessions", desc: "The lecturer generates a QR code for the class with a countdown window, so the code expires automatically." },
      { title: "Anti-proxy checks", desc: "Check-ins are tied to the student's device and location, which stops one student checking in for several others." },
      { title: "Per-course attendance records", desc: "Every session is stored against the course, so lecturers can see who attended and how often." },
      { title: "Student attendance history", desc: "Students and their parents can see attendance across all courses." },
      { title: "Attendance reports", desc: "Course-level summaries make students with low attendance easy to spot." },
      { title: "Staff attendance", desc: "Check-in and check-out records for lecturers and staff.", soon: true },
      { title: "Biometric (fingerprint) attendance", desc: "Fingerprint device integration for institutions that require it.", soon: true },
    ],
    benefits: [
      "Attendance for a 300-seat hall in about a minute",
      "Proxy sign-ins become difficult",
      "Parents can see attendance without calling the school",
      "Records are ready the moment class ends",
    ],
    how: [
      { title: "Lecturer opens a session", desc: "From the course page, the lecturer starts attendance and a QR code appears with a countdown." },
      { title: "Students scan", desc: "Students scan from the GMIS app or web portal on their own phones." },
      { title: "Checks run", desc: "Device and location checks run before the check-in is accepted." },
      { title: "Register updates", desc: "The course register and each student's attendance history update instantly." },
    ],
    example: { title: "A 250-student lecture", body: "A lecturer projects the QR code at the start of a GST class. Students scan as they settle in, the window closes after 15 minutes, and the lecturer already has an accurate register. They no longer need to pass a sheet round for half the lecture." },
  },
  {
    slug: "financial-management", name: "Financial Management", short: "Fees, online payments and records",
    icon: "nav-fees", tone: "gold", mock: "fees",
    tagline: "Fees go straight to the institution, and every naira is accounted for.",
    summary: "Set fee structures per level and session, let students and parents pay online through your own Paystack account, and see who has paid and who still owes, without reconciling bank alerts by hand.",
    problem: "Bursaries spend the start of every term matching bank tellers and transfer screenshots against names. Payment records end up split between the bank, the bursary and the student's word.",
    capabilities: [
      { title: "Fee structures", desc: "Define fee items and amounts per level and session, so each student sees exactly what they owe." },
      { title: "Online payments to your account", desc: "Payments go through Paystack into the institution's own account. GMIS takes no cut of student fees." },
      { title: "Server-side payment verification", desc: "Every payment is checked with the gateway on the server before it is recorded as paid." },
      { title: "Payment records and history", desc: "Each payment is stored with its reference, so students, parents and the bursary see the same history." },
      { title: "Outstanding balances", desc: "See at a glance who has paid, who has part-paid and who still owes." },
      { title: "Handout and departmental payments", desc: "Lecturers can see handout payment status for their students." },
      { title: "Multi-currency ready", desc: "Amounts are stored with their currency, so institutions outside Nigeria can be configured." },
      { title: "Financial reports export", desc: "Downloadable collection reports for the bursary and management.", soon: true },
    ],
    benefits: [
      "Payments are reconciled automatically",
      "All fee revenue goes to the institution, with no platform deduction",
      "Parents can pay from anywhere",
      "Fee status can be part of clearance",
    ],
    how: [
      { title: "Connect your gateway", desc: "The administrator links the institution's own Paystack account in settings." },
      { title: "Set the fees", desc: "Create fee items for each level and session." },
      { title: "Students and parents pay", desc: "They see their balance and pay online, by card, transfer or USSD, as Paystack supports." },
      { title: "Records update", desc: "Once verified, the payment is marked paid everywhere instantly, with a reference for audit." },
    ],
    example: { title: "Second-semester school fees", body: "A university's bursary publishes fees for each level. Students pay from the portal. Instead of sorting through teller copies, the bursar opens the fees view, sees what has been collected so far and who still owes, and sends a reminder through the news and notification tools." },
  },
  {
    slug: "administration", name: "Administration", short: "Users, roles, configuration and control",
    icon: "nav-dashboard", tone: "coral", mock: "admin",
    tagline: "Run the whole institution from one control centre.",
    summary: "Administrators manage users and roles, configure the institution, open and close academic sessions, decide which modules are switched on, and monitor activity across the portal.",
    problem: "Institutional systems are often a patchwork of tools, each with its own logins and admins. Nobody has the full picture, and simple changes need a vendor ticket.",
    capabilities: [
      { title: "Role-based portals", desc: "Separate portals for students, lecturers, administrators and parents. Each person sees only what their role allows." },
      { title: "User management", desc: "Approve students, manage lecturers and administrator accounts, and suspend access when needed." },
      { title: "Institution configuration", desc: "Name, logo, academic structure, grading, payment gateway and portal settings, all managed in-house." },
      { title: "Academic session management", desc: "Create sessions, switch the active semester or term, and control registration windows." },
      { title: "Module switches", desc: "Turn modules such as elections, social feed or AI assistant on or off for your institution." },
      { title: "Dashboard and monitoring", desc: "A live view of students, pending approvals, payments and activity." },
      { title: "Notifications and announcements", desc: "Publish news and send notifications to students and staff." },
      { title: "Your own portal address", desc: "Every institution gets its own address, such as yourschool.gmis.app." },
    ],
    benefits: [
      "The institution controls its own configuration",
      "Each role sees only what it should",
      "Changes take effect immediately, with no vendor ticket",
      "Management can see the whole institution in one place",
    ],
    how: [
      { title: "Your portal is provisioned", desc: "Once your application is approved, GMIS creates your institution's isolated portal and database." },
      { title: "Configure", desc: "Set your structure, grading, fees and branding, using the template for your institution type." },
      { title: "Invite your people", desc: "Import or invite lecturers and students and assign their roles." },
      { title: "Operate and monitor", desc: "Run sessions, approvals, results and announcements from the admin dashboard." },
    ],
    example: { title: "Opening a new session", body: "At the start of a session, the registrar creates the new session, sets it as current, opens course registration for two weeks and publishes a welcome announcement. All of it is done from the admin portal in under ten minutes." },
  },
  {
    slug: "communication", name: "Communication & Campus Life", short: "News, chat, elections and calendar",
    icon: "nav-chat", tone: "indigo", mock: "comms",
    tagline: "Every announcement in one place, not lost in a dozen WhatsApp groups.",
    summary: "Official news, notifications, course chat, a campus social feed, student elections and the academic calendar live inside the same portal students already use for results and fees.",
    problem: "Important notices are scattered across noticeboards, group chats and word of mouth. Students miss deadlines, and student-union elections are hard to run fairly.",
    capabilities: [
      { title: "News and announcements", desc: "Publish official news that every student and staff member can see." },
      { title: "Push and in-app notifications", desc: "Notify users about results, payments and announcements." },
      { title: "Course and direct chat", desc: "Course group chats and direct messages between students and lecturers." },
      { title: "Campus social feed", desc: "A moderated community feed that the institution can switch on or off." },
      { title: "Digital elections", desc: "Run student-union elections with candidates, one vote per eligible student, and transparent results." },
      { title: "Academic calendar", desc: "School-wide events, deadlines and exam dates, shared with students and parents." },
      { title: "Anonymous suggestions", desc: "A channel for students to raise concerns safely." },
      { title: "SMS and WhatsApp broadcasts", desc: "Reach parents and students outside the app.", soon: true },
    ],
    benefits: [
      "One official channel instead of many unofficial ones",
      "Elections that students can trust",
      "Deadlines reach students on time",
      "Parents can see the calendar too",
    ],
    how: [
      { title: "Publish", desc: "Administrators post news and calendar events from the admin portal." },
      { title: "Notify", desc: "Students and staff receive a notification and see it on their dashboard." },
      { title: "Discuss", desc: "Course chats keep class conversation alongside the course itself." },
      { title: "Decide", desc: "Elections open and close on schedule, and results are visible to everyone." },
    ],
    example: { title: "Student-union elections", body: "An electoral committee sets up positions and candidates, and voting opens for 24 hours. Every eligible student votes once from their phone, and results are visible as soon as voting closes. No ballot boxes, no recount disputes." },
  },
  {
    slug: "ai-assistant", name: "AI Academic Assistant", short: "24/7 study support for students",
    icon: "nav-ai", tone: "blue", mock: "ai",
    tagline: "A patient study partner, available at 2 a.m. before the exam.",
    summary: "Students can ask an AI assistant to explain concepts, walk through problems step by step, or give feedback on a draft. It is built into the portal, and the institution can switch it on or off.",
    problem: "Lecturers cannot answer every question from every student, especially the night before an exam. Students turn to whatever they can find online.",
    capabilities: [
      { title: "Concept explanations", desc: "Students ask in plain language and get clear explanations." },
      { title: "Step-by-step problem solving", desc: "Worked solutions that show the method, not only the answer." },
      { title: "Draft feedback", desc: "Feedback on structure and clarity for essays and reports." },
      { title: "Institution-controlled", desc: "The assistant is a module the institution can enable or disable." },
    ],
    benefits: [
      "Students get support outside lecture hours",
      "Lecturers spend less time repeating basic explanations",
      "It lives inside the official portal, with no separate app",
    ],
    how: [
      { title: "Enable the module", desc: "The administrator switches on the AI assistant for the institution." },
      { title: "Students ask", desc: "Students open the assistant from their portal and type a question." },
      { title: "Learn the method", desc: "Answers explain the reasoning so students can apply it themselves." },
    ],
    example: { title: "Exam-week revision", body: "Late at night before a Thermodynamics paper, a student asks the assistant to explain the second law in simple terms, then works through two practice problems step by step and checks each method against the explanation." },
  },
];

export const moduleBySlug = (s: string) => MODULES.find((x) => x.slug === s);

// ── Solutions (institution types) ──────────────────────────
export type Solution = {
  slug: string; name: string; short: string; icon: IconName; tone: Tone;
  stages: string[]; headline: string; intro: string;
  vocabulary: { label: string; value: string }[];
  challenges: string[]; fit: { title: string; desc: string }[];
  modules: string[]; roles: string[];
};

export const SOLUTIONS: Solution[] = [
  {
    slug: "nursery-and-primary", name: "Nursery & Primary Schools", short: "Early years to Primary 6",
    icon: "mk-home", tone: "gold", stages: ["Nursery", "Primary"],
    headline: "Calm, simple administration for the youngest learners.",
    intro: "Nursery and primary schools run on terms, classes and close contact with parents. GMIS gives the school office one place for pupil records, fees, attendance and report sheets, and gives parents a clear view of how their child is doing.",
    vocabulary: [{ label: "Calendar", value: "Terms" }, { label: "Grouping", value: "Classes and arms" }, { label: "Key users", value: "Teachers and parents" }],
    challenges: ["Fee follow-up with parents takes up the first weeks of every term", "Report sheets are compiled by hand", "Parents call the office for every update"],
    fit: [
      { title: "Class-based structure", desc: "Pupils are grouped by class and arm, using the template for nursery and primary schools." },
      { title: "Parent portal first", desc: "Parents see fees, results, attendance and the school calendar on their phones." },
      { title: "Fees without chasing", desc: "Parents pay online, and the bursary sees balances instantly." },
    ],
    modules: ["student-management", "financial-management", "attendance", "communication"], roles: ["parents", "administrators", "lecturers"],
  },
  {
    slug: "secondary-schools", name: "Secondary Schools", short: "JSS & SSS / middle & high school",
    icon: "user-student", tone: "blue", stages: ["Junior Secondary", "Senior Secondary"],
    headline: "From JSS 1 to SSS 3, every result, fee and parent in one place.",
    intro: "Secondary schools handle more subjects, more teachers and higher-stakes exams. GMIS supports junior and senior secondary stages, and combined schools that run several stages under one roof.",
    vocabulary: [{ label: "Calendar", value: "Terms" }, { label: "Grouping", value: "JSS / SSS classes" }, { label: "Key users", value: "Subject teachers, form teachers, parents" }],
    challenges: ["Compiling results across many subjects", "Keeping parents informed without endless calls", "Fee tracking across hundreds of families"],
    fit: [
      { title: "Multi-stage support", desc: "Run nursery, primary, JSS and SSS together as a combined school, or any single stage." },
      { title: "Subject teachers enter scores", desc: "Each teacher enters scores for their own subjects. The school releases results when they are ready." },
      { title: "Student elections and clubs", desc: "Run prefect or student-council elections digitally." },
    ],
    modules: ["academic-management", "student-management", "financial-management", "communication"], roles: ["administrators", "lecturers", "parents", "students"],
  },
  {
    slug: "colleges-of-education", name: "Colleges of Education", short: "NCE and teacher education",
    icon: "mk-reader", tone: "emerald", stages: ["NCE"],
    headline: "Teacher education, run on modern infrastructure.",
    intro: "Colleges of Education combine semester-based academics with the regulatory expectations of teacher-training bodies. GMIS comes with an academic template built for NCE programmes.",
    vocabulary: [{ label: "Calendar", value: "Sessions and semesters" }, { label: "Grouping", value: "Schools, departments, levels" }, { label: "Key users", value: "Lecturers, exam office, students" }],
    challenges: ["Course registration across combined-subject programmes", "Slow, manual compilation of results", "Paper-based clearance at graduation"],
    fit: [
      { title: "NCE academic template", desc: "Programmes, levels and course units are set up the way Colleges of Education work." },
      { title: "Digital clearance", desc: "Final-year clearance is tracked across offices, not on a paper form." },
      { title: "Transcripts", desc: "Every released result builds the student's academic record." },
    ],
    modules: ["academic-management", "student-management", "attendance", "financial-management"], roles: ["students", "lecturers", "administrators"],
  },
  {
    slug: "polytechnics", name: "Polytechnics", short: "ND and HND programmes",
    icon: "mk-construct", tone: "coral", stages: ["ND", "HND"],
    headline: "Built for the ND–HND structure, practical classes included.",
    intro: "Polytechnics run two-tier programmes with large practical classes and strict attendance requirements. GMIS has a polytechnic template with ND and HND stages, and QR attendance that copes with large labs and workshops.",
    vocabulary: [{ label: "Calendar", value: "Sessions and semesters" }, { label: "Grouping", value: "Schools, departments, ND / HND levels" }, { label: "Key users", value: "Lecturers, HODs, students" }],
    challenges: ["Attendance in large practical classes", "Managing two programme tiers in one institution", "Fee collection at scale"],
    fit: [
      { title: "ND and HND stages", desc: "Both tiers run side by side in one institution, each with its own levels." },
      { title: "QR attendance for large classes", desc: "Check-in for a full workshop takes about a minute." },
      { title: "Bulk onboarding", desc: "Import each new intake from CSV." },
    ],
    modules: ["attendance", "academic-management", "financial-management", "administration"], roles: ["students", "lecturers", "administrators"],
  },
  {
    slug: "universities", name: "Universities", short: "Undergraduate and postgraduate",
    icon: "mk-ribbon", tone: "indigo", stages: ["Undergraduate", "Postgraduate"],
    headline: "University-scale records, results and student services.",
    intro: "Universities need faculties, departments, credit units, CGPA and degree classifications, for thousands of students across undergraduate and postgraduate programmes. GMIS provides a university template and a separate database for each institution.",
    vocabulary: [{ label: "Calendar", value: "Sessions and semesters" }, { label: "Grouping", value: "Faculties, departments, levels" }, { label: "Key users", value: "Lecturers, exam officers, registry, bursary" }],
    challenges: ["Results passing through several offices", "Student services spread across many systems", "Elections and welfare at large scale"],
    fit: [
      { title: "Faculty-department structure", desc: "Model your real hierarchy, with undergraduate and postgraduate stages." },
      { title: "CGPA and classification", desc: "Grading scales and CGPA computation follow your rules." },
      { title: "Complete student experience", desc: "Results, fees, timetable, clearance, elections and AI support in one app." },
    ],
    modules: ["academic-management", "student-management", "financial-management", "communication", "ai-assistant"], roles: ["students", "lecturers", "administrators", "parents"],
  },
  {
    slug: "vocational-and-professional", name: "Vocational & Professional Institutes", short: "Skills, trades and certifications",
    icon: "mk-hammer", tone: "gold", stages: ["Vocational", "Professional", "Custom"],
    headline: "Flexible structure for skills and certification programmes.",
    intro: "Technical institutes, trade schools, professional academies and other educational organisations rarely fit a standard school model. GMIS supports custom stages, so you can model cohorts, tracks and certifications your way.",
    vocabulary: [{ label: "Calendar", value: "Cohorts or terms" }, { label: "Grouping", value: "Tracks and custom stages" }, { label: "Key users", value: "Instructors, administrators, trainees" }],
    challenges: ["Off-the-shelf school software assumes a fixed structure", "Short cohorts need fast onboarding", "Certification records must be reliable"],
    fit: [
      { title: "Custom stages", desc: "Define stages that match your programmes." },
      { title: "Quick cohort onboarding", desc: "Import trainees from a spreadsheet for every cohort." },
      { title: "Attendance and results", desc: "Track participation and assessment for certification." },
    ],
    modules: ["student-management", "attendance", "academic-management", "financial-management"], roles: ["students", "lecturers", "administrators"],
  },
];

export const solutionBySlug = (s: string) => SOLUTIONS.find((x) => x.slug === s);

// ── Roles (for/[role]) ─────────────────────────────────────
export type Role = {
  slug: string; name: string; icon: IconName; tone: Tone; headline: string; intro: string;
  can: { icon: IconName; title: string; desc: string }[];
  day: { time: string; text: string }[];
};

export const ROLES: Role[] = [
  {
    slug: "students", name: "Students", icon: "user-student", tone: "blue",
    headline: "Your whole academic life, in your pocket.",
    intro: "Check results the moment they are released, pay fees, register courses, see today's classes and get study help, all from one app on web, Android or iOS.",
    can: [
      { icon: "nav-results", title: "Results, GPA and CGPA", desc: "See released results with automatically calculated GPA and CGPA, and your full transcript." },
      { icon: "nav-payments", title: "Pay fees online", desc: "See exactly what you owe and pay securely. Your history is always available." },
      { icon: "nav-courses", title: "Course registration", desc: "Register courses each semester and print your course form." },
      { icon: "nav-timetable", title: "Live timetable", desc: "See what is on now and what is next, with venues." },
      { icon: "nav-attendance", title: "QR attendance", desc: "Check into class by scanning the lecturer's code." },
      { icon: "nav-gpa", title: "GPA simulator", desc: "Plan the scores you need before results come out." },
      { icon: "nav-clearance", title: "Digital clearance", desc: "Track clearance across offices without queues." },
      { icon: "nav-ai", title: "AI study assistant", desc: "Get explanations and worked solutions at any hour." },
      { icon: "nav-voting", title: "Vote in elections", desc: "Take part in student-union elections from your phone." },
    ],
    day: [
      { time: "07:40", text: "A notification arrives: today's 8:00 class has moved to LT2." },
      { time: "08:05", text: "Scans the lecturer's QR code and is marked present." },
      { time: "13:10", text: "Pays the outstanding acceptance fee from the payments screen." },
      { time: "18:30", text: "First-semester results are released, and the CGPA updates automatically." },
      { time: "22:15", text: "Asks the AI assistant to explain a tricky circuit-analysis problem." },
    ],
  },
  {
    slug: "lecturers", name: "Lecturers & Teachers", icon: "user-lecturer", tone: "emerald",
    headline: "Less paperwork, more teaching.",
    intro: "See your courses and students, take attendance in seconds, enter and submit scores, and share handouts, without spreadsheets or registers passed around the class.",
    can: [
      { icon: "nav-courses", title: "My courses", desc: "Every course allocated to you, with its registered students." },
      { icon: "nav-attendance", title: "QR attendance", desc: "Open a time-limited attendance session and watch check-ins arrive." },
      { icon: "academic-result", title: "Score entry", desc: "Enter CA and exam scores by matric number, then submit and lock." },
      { icon: "nav-students", title: "Student profiles", desc: "View the students on each of your courses." },
      { icon: "nav-handouts", title: "Handouts", desc: "Share course materials and see handout payment status." },
      { icon: "nav-timetable", title: "Timetable", desc: "Your teaching schedule and venues in one view." },
    ],
    day: [
      { time: "08:00", text: "Opens a QR attendance session for 180 students; check-in is done by 08:04." },
      { time: "11:30", text: "Uploads the week's handout to the course page." },
      { time: "15:00", text: "Enters the remaining exam scores and submits the course result." },
      { time: "15:02", text: "The result is locked and sent to the exam office for release." },
    ],
  },
  {
    slug: "administrators", name: "Administrators", icon: "user-admin", tone: "gold",
    headline: "The whole institution at a glance, and under control.",
    intro: "Registrars, bursars, exam officers and ICT units manage approvals, academic setup, results release, fees, ID cards, elections and announcements from one admin portal.",
    can: [
      { icon: "nav-approvals", title: "Student approvals", desc: "Review and approve self-registered students." },
      { icon: "nav-academic", title: "Academic setup", desc: "Faculties, departments, courses, sessions and grading." },
      { icon: "academic-result", title: "Results release", desc: "Review submitted results and release them to students." },
      { icon: "nav-fees", title: "Fees and payments", desc: "Fee structures, gateway configuration and payment tracking." },
      { icon: "nav-idcards", title: "ID cards", desc: "Generate student ID cards ready for printing." },
      { icon: "nav-elections", title: "Elections", desc: "Positions, candidates, voting windows and results." },
      { icon: "nav-news", title: "News and notifications", desc: "Publish announcements to the whole institution." },
      { icon: "action-upload", title: "Bulk import", desc: "Onboard students, lecturers and courses from CSV." },
    ],
    day: [
      { time: "09:00", text: "Approves 64 pending student registrations from the queue." },
      { time: "10:30", text: "Opens course registration for the new semester." },
      { time: "14:00", text: "Releases the Faculty of Science's first-semester results." },
      { time: "16:45", text: "Publishes the convocation date to students and parents." },
    ],
  },
  {
    slug: "parents", name: "Parents & Guardians", icon: "user-parent", tone: "coral",
    headline: "Stay close to your child's progress, without calling the school.",
    intro: "Parents link to their child's record to see results, fee status, attendance and the school calendar, so there are no surprises at the end of term.",
    can: [
      { icon: "nav-results", title: "Results", desc: "See your child's released results." },
      { icon: "nav-payments", title: "Fee status", desc: "See what has been paid and what is outstanding." },
      { icon: "nav-attendance", title: "Attendance", desc: "See attendance across courses or subjects." },
      { icon: "nav-calendar", title: "Calendar", desc: "Resumption, exams and events in one calendar." },
    ],
    day: [
      { time: "07:30", text: "Checks the calendar: mid-term break starts Friday." },
      { time: "12:00", text: "Sees that attendance for the week is complete." },
      { time: "19:00", text: "Results are released, and they review them with their child that evening." },
    ],
  },
];

export const roleBySlug = (s: string) => ROLES.find((x) => x.slug === s);

// ── Security (verified architecture facts only) ────────────
export const SECURITY = [
  { icon: "mk-server" as IconName, title: "A separate database for every institution", desc: "Each institution runs on its own dedicated database project. Student records, files and logins are never stored alongside another school's." },
  { icon: "mk-key" as IconName, title: "Role-based access", desc: "Students, lecturers, administrators and parents each have their own portal, and see only what their role allows." },
  { icon: "mk-person-add" as IconName, title: "Approval before access", desc: "Self-registered students cannot use the portal until an administrator approves them." },
  { icon: "mk-lock" as IconName, title: "Encrypted in transit", desc: "All traffic is served over HTTPS with strict transport security and a restrictive content-security policy." },
  { icon: "mk-shield" as IconName, title: "Payments verified on the server", desc: "Payments are confirmed with the gateway on the server before they are recorded, so a payment cannot be marked as paid from the browser." },
  { icon: "mk-eye" as IconName, title: "Secrets stay on the server", desc: "Privileged database keys are never sent to browsers or apps. Public lookups go through restricted views." },
  { icon: "mk-reader" as IconName, title: "Audit trail", desc: "Sensitive platform actions are recorded in an audit log." },
  { icon: "mk-wallet" as IconName, title: "Your money, your account", desc: "Fees are paid into the institution's own payment-gateway account. GMIS never holds school funds." },
];

// ── FAQs ───────────────────────────────────────────────────
export const FAQ_GENERAL: [string, string][] = [
  ["What kinds of institutions can use GMIS?", "Nursery and primary schools, secondary schools, combined schools, Colleges of Education, polytechnics, universities, and vocational and professional institutes. When your portal is provisioned, you choose an academic structure template for your institution type."],
  ["Does each institution get its own system?", "Yes. Every institution gets its own portal address, such as yourschool.gmis.app, and its own dedicated database. No data is shared between institutions."],
  ["Does GMIS take a cut of student fee payments?", "No. Institutions connect their own Paystack account, and student payments go directly to the institution."],
  ["Is there a mobile app?", "GMIS runs in any modern browser and is built as a cross-platform app for Android and iOS from the same codebase."],
  ["Can we bring our existing student data?", "Yes. Students, lecturers and courses can be imported from CSV, and our team helps with migration during onboarding."],
  ["How do we get started?", "Submit your institution's application with its registration documents. Once it is reviewed and approved, your portal is provisioned and you can start configuring it."],
];

export const FAQ_PRICING: [string, string][] = [
  ["What is the difference between plans?", "Plans differ by capacity: the number of students and lecturers the portal supports. Contact us to confirm which modules are included for your institution."],
  ["Can we pay for longer periods?", "Yes. Plans can be billed monthly, quarterly, every six months or yearly, and longer cycles cost less per month."],
  ["Are student fees affected by our subscription?", "No. Your subscription is separate from student payments, and GMIS takes no cut of school fees."],
  ["What happens if a subscription lapses?", "Overdue portals are locked automatically and reopened once the subscription is renewed. Your data is kept."],
  ["Do you offer discounts for large or multi-campus groups?", "Talk to us. Enterprise arrangements are available for large institutions."],
];

// ── Guides (Resources) ─────────────────────────────────────
export const GUIDES = [
  { icon: "mk-rocket" as IconName, tone: "blue" as Tone, title: "Onboarding checklist", read: "5 min",
    steps: ["Prepare your institution's registration certificate, approval letter and letterhead", "Submit the application at gmis.app/register", "Choose your institution type and academic template", "Once approved, sign in to your new admin portal", "Configure sessions, grading and fees", "Import or invite lecturers and students"] },
  { icon: "action-upload" as IconName, tone: "emerald" as Tone, title: "Importing students from CSV", read: "4 min",
    steps: ["Export your current register from Excel or your old system as CSV", "Match the columns to the GMIS import template", "Upload from Admin → Bulk import", "Review the preview and fix any flagged rows", "Confirm the import; students can then sign in"] },
  { icon: "academic-result" as IconName, tone: "indigo" as Tone, title: "Releasing a semester's results", read: "3 min",
    steps: ["Make sure the grading scale is set for the session", "Lecturers enter and submit scores for their courses", "Review submissions in Admin → Results", "Release by course or department", "Students are notified, and GPA and CGPA update"] },
  { icon: "nav-paystack" as IconName, tone: "gold" as Tone, title: "Connecting online payments", read: "3 min",
    steps: ["Create or open your institution's Paystack account", "Copy your API keys from the Paystack dashboard", "Add them in Admin → Payment gateway", "Create fee items for each level and session", "Make a small test payment to confirm"] },
];

export const NAV = {
  features: MODULES.map((x) => ({ href: `/features/${x.slug}`, title: x.name, desc: x.short, icon: x.icon, tone: x.tone })),
  solutions: SOLUTIONS.map((x) => ({ href: `/solutions/${x.slug}`, title: x.name, desc: x.short, icon: x.icon, tone: x.tone })),
  roles: ROLES.map((x) => ({ href: `/for/${x.slug}`, title: x.name, desc: x.headline, icon: x.icon, tone: x.tone })),
};

export const INSTITUTION_TYPES = [
  "Nursery schools", "Primary schools", "Junior secondary", "Senior secondary", "Combined schools",
  "Colleges of Education", "Polytechnics", "Universities", "Postgraduate schools",
  "Vocational institutes", "Professional academies", "Training centres",
];
