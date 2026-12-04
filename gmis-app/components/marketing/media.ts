/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */
// ============================================================
// Marketing photos. Drop a JPG at gmis-app/public/<src> and it
// appears on the site; until then a labelled placeholder shows
// what picture belongs there. Full list: public/media/README.md
// ============================================================
import type { IconName } from "@/components/ui/Icon";

export type Media = { src: string; alt: string; icon: IconName };

const mk = (src: string, alt: string, icon: IconName): Media => ({ src: `/media/${src}.jpg`, alt, icon });

export const SOLUTION_MEDIA: Record<string, Media> = {
  "nursery-and-primary": mk("solutions/nursery-and-primary", "Young pupils in uniform learning together in a bright primary classroom", "mk-home"),
  "secondary-schools": mk("solutions/secondary-schools", "Secondary school students in uniform working together in class", "nav-courses"),
  "colleges-of-education": mk("solutions/colleges-of-education", "A student teacher leading a lesson in front of a class", "user-lecturer"),
  "polytechnics": mk("solutions/polytechnics", "Polytechnic students at work in a lab or technical workshop", "nav-settings"),
  "universities": mk("solutions/universities", "University students walking and talking together on campus", "user-student"),
  "vocational-and-professional": mk("solutions/vocational-and-professional", "Trainees learning a hands-on trade with an instructor", "nav-academic"),
};

export const ROLE_MEDIA: Record<string, Media> = {
  students: mk("roles/students", "Two or three students chatting together, looking at a phone", "user-student"),
  lecturers: mk("roles/lecturers", "A lecturer teaching an engaged class", "user-lecturer"),
  administrators: mk("roles/administrators", "School office staff working together at a desk", "user-admin"),
  parents: mk("roles/parents", "A parent and child checking school progress on a phone", "user-parent"),
};

export const FEATURE_MEDIA: Record<string, Media> = {
  "student-management": mk("features/student-management", "A registry officer helping a new student enrol", "user-student"),
  "academic-management": mk("features/academic-management", "Students writing an exam in a hall", "nav-results"),
  "attendance": mk("features/attendance", "A student scanning a QR code with a phone at the start of class", "nav-attendance"),
  "financial-management": mk("features/financial-management", "A parent paying school fees on a phone", "nav-payments"),
  "administration": mk("features/administration", "An administrator reviewing records on a laptop", "user-admin"),
  "communication": mk("features/communication", "Students reading campus news together on their phones", "nav-news"),
  "ai-assistant": mk("features/ai-assistant", "A student studying with a laptop and notes", "nav-ai"),
};
