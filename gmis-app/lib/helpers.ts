// ============================================================
// GMIS — Helper Functions
// Complete set — all functions used across student pages.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Platform } from "react-native";
import { formatCurrency, getActiveLocaleConfig } from "@/lib/formatters";

// ── Validation ─────────────────────────────────────────────
export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isValidMatric(value: string): boolean {
  return value.trim().length >= 4;
}

// 8–72 chars (bcrypt truncates beyond 72 bytes), with at least one letter and one digit.
export const PASSWORD_RULE_MESSAGE =
  "Password must be 8–72 characters and include at least one letter and one number";
export function isValidPassword(value: string): boolean {
  return value.length >= 8 && value.length <= 72 && /[A-Za-z]/.test(value) && /\d/.test(value);
}

// ── Tenant slug detection ──────────────────────────────────
export function getTenantSlug(): string | null {
  if (Platform.OS !== "web") return null;
  try {
    const hostname = window.location.hostname;
    // Vercel preview/production hosts (thegmis-git-develop-….vercel.app) are not
    // school subdomains: treat them like the bare domain so the public site shows.
    if (hostname.endsWith(".vercel.app")) return null;
    const parts    = hostname.split(".");
    if (parts.length >= 3 && parts[0] !== "www" && parts[0] !== "localhost" && parts[0] !== "") {
      return parts[0].toLowerCase();
    }
  } catch { /* SSR */ }
  return null;
}

// ── Tenant redirect ────────────────────────────────────────
export function redirectToTenant(slug: string, path = "/login"): void {
  if (Platform.OS !== "web") return;
  try {
    const { protocol, hostname, port } = window.location;
    const parts      = hostname.split(".");
    const baseDomain = parts.length >= 2 ? parts.slice(-2).join(".") : hostname;
    const portStr    = port ? `:${port}` : "";
    window.location.href = `${protocol}//${slug}.${baseDomain}${portStr}${path}`;
  } catch { window.location.reload(); }
}

// ── Formatting ─────────────────────────────────────────────
export function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

// Formats money in the active institution's currency (registered by
// TenantContext). Schools without a currency set keep the original output.
export function formatMoney(amount: number): string {
  const cfg = getActiveLocaleConfig();
  if (cfg?.currencyCode && cfg.currencyCode.toUpperCase() !== "NGN") {
    return formatCurrency(amount, cfg);
  }
  return new Intl.NumberFormat("en-NG", {
    style:                 "currency",
    currency:              "NGN",
    minimumFractionDigits: 0,
  }).format(amount);
}

/** @deprecated Use formatMoney. Kept so older imports keep compiling. */
export const formatNaira = formatMoney;

export function formatDate(dateStr: string): string {
  if (!dateStr) return "—";
  const cfg = getActiveLocaleConfig();
  try {
    return new Intl.DateTimeFormat(cfg?.locale || "en-NG", {
      ...(cfg?.timezone ? { timeZone: cfg.timezone } : {}),
      day:   "numeric",
      month: "short",
      year:  "numeric",
    }).format(new Date(dateStr));
  } catch { return dateStr; }
}

export function formatGPA(gpa: number, max = 5): string {
  if (!gpa || gpa < 0) return "0.00";
  return Math.min(gpa, max).toFixed(2);
}

// ── Time ago ───────────────────────────────────────────────
export function timeAgo(dateStr: string): string {
  if (!dateStr) return "";
  try {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins  = Math.floor(diff / 60_000);
    const hrs   = Math.floor(mins  / 60);
    const days  = Math.floor(hrs   / 24);
    const weeks = Math.floor(days  / 7);
    const months= Math.floor(days  / 30);

    if (mins  < 1)  return "just now";
    if (mins  < 60) return `${mins}m ago`;
    if (hrs   < 24) return `${hrs}h ago`;
    if (days  < 7)  return `${days}d ago`;
    if (weeks < 4)  return `${weeks}w ago`;
    if (months < 12)return `${months}mo ago`;
    return formatDate(dateStr);
  } catch { return ""; }
}

// ── Honour class ───────────────────────────────────────────
export function getHonourClass(gpa: number): string {
  if (gpa >= 4.5) return "First Class Honours";
  if (gpa >= 3.5) return "Second Class (Upper)";
  if (gpa >= 2.5) return "Second Class (Lower)";
  if (gpa >= 1.5) return "Third Class";
  if (gpa >= 1.0) return "Pass";
  return "Fail";
}

// ── Initials ───────────────────────────────────────────────
export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => (w[0] ?? "").toUpperCase())
    .join("");
}

// ── Greeting ───────────────────────────────────────────────
export function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

// ── HTML Escaping (XSS prevention for printable receipts/transcripts) ──
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ── Cross-platform UUID v4 (Hermes / React Native safe) ────
export function generateUuidV4(): string {
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
