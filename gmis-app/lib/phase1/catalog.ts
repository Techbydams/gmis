/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import type { AcademicStructureTemplate, InstitutionCategory } from "./types";

export interface CountryPreset {
  code: string;
  name: string;
  currencyCode: string;
  currencyMinorUnits: number;
  locale: string;
  timezone: string;
  language: string;
  dateFormat: string;
  regionsHint: string;
}

export const COUNTRY_PRESETS: CountryPreset[] = [
  {
    code: "NG",
    name: "Nigeria",
    currencyCode: "NGN",
    currencyMinorUnits: 2,
    locale: "en-NG",
    timezone: "Africa/Lagos",
    language: "en",
    dateFormat: "DD/MM/YYYY",
    regionsHint: "State (e.g. Lagos, FCT Abuja, Oyo)",
  },
  {
    code: "BJ",
    name: "Benin Republic",
    currencyCode: "XOF",
    currencyMinorUnits: 0,
    locale: "fr-BJ",
    timezone: "Africa/Porto-Novo",
    language: "fr",
    dateFormat: "DD/MM/YYYY",
    regionsHint: "Department (e.g. Littoral, Ouémé, Atlantique)",
  },
  {
    code: "GH",
    name: "Ghana",
    currencyCode: "GHS",
    currencyMinorUnits: 2,
    locale: "en-GH",
    timezone: "Africa/Accra",
    language: "en",
    dateFormat: "DD/MM/YYYY",
    regionsHint: "Region (e.g. Greater Accra, Ashanti)",
  },
  {
    code: "KE",
    name: "Kenya",
    currencyCode: "KES",
    currencyMinorUnits: 2,
    locale: "en-KE",
    timezone: "Africa/Nairobi",
    language: "en",
    dateFormat: "DD/MM/YYYY",
    regionsHint: "County (e.g. Nairobi, Mombasa, Kiambu)",
  },
  {
    code: "ZA",
    name: "South Africa",
    currencyCode: "ZAR",
    currencyMinorUnits: 2,
    locale: "en-ZA",
    timezone: "Africa/Johannesburg",
    language: "en",
    dateFormat: "YYYY-MM-DD",
    regionsHint: "Province (e.g. Gauteng, Western Cape)",
  },
  {
    code: "GB",
    name: "United Kingdom",
    currencyCode: "GBP",
    currencyMinorUnits: 2,
    locale: "en-GB",
    timezone: "Europe/London",
    language: "en",
    dateFormat: "DD/MM/YYYY",
    regionsHint: "County / Authority (e.g. Greater London, Surrey)",
  },
  {
    code: "US",
    name: "United States",
    currencyCode: "USD",
    currencyMinorUnits: 2,
    locale: "en-US",
    timezone: "America/New_York",
    language: "en",
    dateFormat: "MM/DD/YYYY",
    regionsHint: "State (e.g. New York, Texas, California)",
  },
  {
    code: "FR",
    name: "France",
    currencyCode: "EUR",
    currencyMinorUnits: 2,
    locale: "fr-FR",
    timezone: "Europe/Paris",
    language: "fr",
    dateFormat: "DD/MM/YYYY",
    regionsHint: "Académie / Département (e.g. Paris, Lyon)",
  },
  {
    code: "CA",
    name: "Canada",
    currencyCode: "CAD",
    currencyMinorUnits: 2,
    locale: "en-CA",
    timezone: "America/Toronto",
    language: "en",
    dateFormat: "YYYY-MM-DD",
    regionsHint: "Province (e.g. Ontario, Quebec, British Columbia)",
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    currencyCode: "AED",
    currencyMinorUnits: 2,
    locale: "en-AE",
    timezone: "Asia/Dubai",
    language: "en",
    dateFormat: "DD/MM/YYYY",
    regionsHint: "Emirate (e.g. Dubai, Abu Dhabi, Sharjah)",
  },
];

export const LANGUAGE_OPTIONS = [
  { key: "en", label: "English" },
  { key: "fr", label: "Français (French)" },
  { key: "ar", label: "العربية (Arabic)" },
  { key: "es", label: "Español (Spanish)" },
  { key: "pt", label: "Português (Portuguese)" },
];

export interface StageDescriptor {
  key: string;
  label: string;
  group: "k12" | "tertiary" | "vocational";
  ageTier: "early_childhood" | "child" | "teen" | "adult";
}

export const STAGE_CATALOG: StageDescriptor[] = [
  { key: "nursery", label: "Nursery / Early Years", group: "k12", ageTier: "early_childhood" },
  { key: "primary", label: "Primary / Elementary", group: "k12", ageTier: "child" },
  { key: "junior_secondary", label: "Junior Secondary (JSS / Middle)", group: "k12", ageTier: "teen" },
  { key: "senior_secondary", label: "Senior Secondary (SSS / High)", group: "k12", ageTier: "teen" },
  { key: "maternelle", label: "Maternelle", group: "k12", ageTier: "early_childhood" },
  { key: "primaire", label: "Primaire (CI–CM2)", group: "k12", ageTier: "child" },
  { key: "college", label: "Collège (6e–3e)", group: "k12", ageTier: "teen" },
  { key: "lycee", label: "Lycée (2nde–Tle)", group: "k12", ageTier: "teen" },
  { key: "eyfs", label: "Early Years (EYFS)", group: "k12", ageTier: "early_childhood" },
  { key: "sixth_form", label: "Sixth Form (KS5)", group: "k12", ageTier: "teen" },
  { key: "prek", label: "Pre-Kindergarten", group: "k12", ageTier: "early_childhood" },
  { key: "elementary", label: "Elementary (Grades K–5)", group: "k12", ageTier: "child" },
  { key: "middle", label: "Middle School (Grades 6–8)", group: "k12", ageTier: "teen" },
  { key: "high", label: "High School (Grades 9–12)", group: "k12", ageTier: "teen" },
  { key: "undergraduate", label: "Undergraduate", group: "tertiary", ageTier: "adult" },
  { key: "postgraduate", label: "Postgraduate", group: "tertiary", ageTier: "adult" },
  { key: "nd", label: "National Diploma (ND)", group: "tertiary", ageTier: "adult" },
  { key: "hnd", label: "Higher National Diploma (HND)", group: "tertiary", ageTier: "adult" },
  { key: "nce", label: "NCE Teaching Programme", group: "tertiary", ageTier: "adult" },
  { key: "vocational", label: "Vocational & Trade Certification", group: "vocational", ageTier: "adult" },
  { key: "professional", label: "Professional / Executive", group: "vocational", ageTier: "adult" },
  { key: "custom", label: "Custom Educational Stage", group: "k12", ageTier: "adult" },
];

export const STAGE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  STAGE_CATALOG.map((s) => [s.key, s.label]),
);

// Safe fallback in case DB catalog has not yet been seeded in preview mode
export const FALLBACK_CATEGORIES: InstitutionCategory[] = [
  {
    id: "fallback-combined-k12",
    key: "combined_k12",
    label: "Combined School (Nursery / Primary / Secondary)",
    description: "Operate Nursery, Primary, Junior & Senior Secondary under one tenant portal.",
    supports_multi_stage: true,
    default_stages: ["nursery", "primary", "junior_secondary", "senior_secondary"],
    default_template_id: null,
    required_doc_types: [
      { key: "registration_cert", label: "Government / Business Registration Certificate", required: true },
      { key: "ministry_approval", label: "Ministry of Education Approval Letter", required: true },
      { key: "letterhead", label: "Official School Letterhead", required: true },
    ],
    is_active: true,
    sort_order: 1,
  },
  {
    id: "fallback-university",
    key: "university",
    label: "University",
    description: "Degree-awarding tertiary institution (Undergraduate & Postgraduate).",
    supports_multi_stage: true,
    default_stages: ["undergraduate", "postgraduate"],
    default_template_id: null,
    required_doc_types: [
      { key: "registration_cert", label: "Charter / Incorporation Certificate", required: true },
      { key: "regulatory_accreditation", label: "Regulatory Accreditation Licence", required: true },
      { key: "letterhead", label: "Official University Letterhead", required: true },
    ],
    is_active: true,
    sort_order: 2,
  },
];

export const FALLBACK_TEMPLATES: AcademicStructureTemplate[] = [];
