// ============================================================
// GMIS — Marketing site shell + shared building blocks
// Web-only DOM components (semantic HTML for SEO). Rendered
// from app/(landing)/_layout.tsx around every public page.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Fragment, useEffect, useRef, useState, type ReactNode, type MouseEvent } from "react";
import { Image } from "react-native";
import { useRouter, usePathname } from "expo-router";
import { Icon, type IconName } from "@/components/ui/Icon";
import { marketing as m } from "@/theme/tokens";
import { SITE_CSS, FONT_HREF } from "./styles";
import { initMotion } from "./motion";
import { BOOT_CSS, Preloader, usePreloader, whenSiteReady } from "./Preloader";
import { usePrefetchSite } from "./prefetch";
import { NAV, CONTACT, type Tone } from "./content";
import type { Media } from "./media";

const LOGO = require("@/assets/gmis_logo_light.png");

export const toneColor: Record<Tone, string> = {
  blue: m.blue, indigo: m.indigo, gold: m.goldInk, emerald: m.emeraldInk, coral: m.coral,
};

// ── Link (crawlable <a>, client-side navigation) ───────────
export function A({ href, className, children, onClick, ...rest }: {
  href: string; className?: string; children: ReactNode; onClick?: () => void; [k: string]: any;
}) {
  const router = useRouter();
  const external = /^(https?:|mailto:|tel:)/.test(href);
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.();
    if (external || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (href.startsWith("#")) return;
    e.preventDefault();
    router.push(href as any);
  };
  return (
    <a href={href} className={className} onClick={handle}
      {...(external && !href.startsWith("mailto") ? { target: "_blank", rel: "noopener noreferrer" } : {})} {...rest}>
      {children}
    </a>
  );
}

// ── Small primitives ───────────────────────────────────────
export const Ico = ({ name, tone = "blue", size = 22 }: { name: IconName; tone?: Tone; size?: number }) => (
  <span className={`gm-ico ${tone}`}><Icon name={name} size={size} color={toneColor[tone]} /></span>
);

export const Eyebrow = ({ children }: { children: ReactNode }) => (
  <span className="gm-eyebrow"><i />{children}</span>
);

export const Arrow = () => <span className="arr"><Icon name="ui-forward" size={16} color="currentColor" /></span>;

export function SplitWords({ text, className }: { text: string; className?: string }) {
  return (
    <span className={`gm-words ${className || ""}`} aria-label={text}>
      {text.split(" ").map((w, i, all) => (
        <Fragment key={i}>
          <span className="w" aria-hidden><span style={{ ["--i" as any]: i }}>{w}</span></span>
          {i < all.length - 1 ? " " : null}
        </Fragment>
      ))}
    </span>
  );
}

export function Head({ eyebrow, title, lead, center }: { eyebrow?: string; title: ReactNode; lead?: ReactNode; center?: boolean }) {
  return (
    <div className={`gm-head ${center ? "gm-center" : ""}`}>
      {eyebrow && <div data-reveal><Eyebrow>{eyebrow}</Eyebrow></div>}
      <h2 className="gm-h2" data-reveal>{title}</h2>
      {lead && <p className="gm-lead" data-reveal>{lead}</p>}
    </div>
  );
}

export function Checks({ items, tone = "emerald" }: { items: ReactNode[]; tone?: Tone }) {
  return (
    <ul className="gm-checks">
      {items.map((t, i) => (
        <li key={i}><span><Icon name="ui-check" size={14} color={toneColor[tone]} /></span><span>{t}</span></li>
      ))}
    </ul>
  );
}

export function Faq({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <div className="gm-faq" data-stagger>
      {items.map(([q, a]) => (
        <details key={q} data-reveal>
          <summary>{q}<span className="pl"><Icon name="ui-add" size={18} color={m.blue} /></span></summary>
          <div className="ans">{a}</div>
        </details>
      ))}
    </div>
  );
}

export function Aurora() {
  return <div className="gm-aurora" aria-hidden><b /><b /><b /></div>;
}

/** A photo slot: shows public/<media.src> once it exists, a calm illustrated placeholder until then. */
export function Photo({ media, tone = "blue", ratio = "4 / 3", reveal = true, priority = false, sizes = "(max-width: 760px) 100vw, (max-width: 1100px) 50vw, 560px" }: {
  media: Media; tone?: Tone; ratio?: string; reveal?: boolean; priority?: boolean; sizes?: string;
}) {
  // Optimised WebP copies (640w, 1200w) sit next to each JPG; the JPG stays as the fallback.
  const base = media.src.replace(/\.jpg$/, "");
  const ref = useRef<HTMLImageElement>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => { const i = ref.current; if (i?.complete && i.naturalWidth > 0) setOk(true); }, []);
  return (
    <figure className={`gm-photo ${tone} ${ok ? "ok" : ""}`} style={{ aspectRatio: ratio }} title={ok ? undefined : media.alt} {...(reveal ? { "data-reveal": "zoom" } : {})}>
      <div className="gm-photo-ph" aria-hidden>
        <b /><b />
        <span className="gm-photo-ico"><Icon name={media.icon} size={34} color={toneColor[tone]} /></span>
      </div>
      <img ref={ref} src={media.src} srcSet={`${base}-640.webp 640w, ${base}-1280.webp 1200w`} sizes={sizes}
        alt={media.alt} width={1200} height={896} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"}
        decoding="async" onLoad={() => setOk(true)} onError={() => setOk(false)} />
    </figure>
  );
}

export function PageHero({ crumbs, eyebrow, title, lead, children, media, tone }: {
  crumbs?: { href: string; label: string }[]; eyebrow?: string; title: string; lead?: ReactNode; children?: ReactNode;
  media?: Media; tone?: Tone;
}) {
  const copy = (
    <>
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <h1 className="gm-display" style={{ marginTop: 20, maxWidth: 900 }}><SplitWords text={title} /></h1>
      {lead && <p className="gm-lead" data-reveal>{lead}</p>}
      {children}
    </>
  );
  return (
    <section className={`gm-phero ${media ? "has-media" : ""}`}>
      <Aurora /><div className="gm-gridbg" />
      <div className="gm-wrap gm-rel">
        {crumbs && (
          <nav className="gm-crumbs" aria-label="Breadcrumb">
            <A href="/">Home</A>
            {crumbs.map((c) => (<span key={c.href} style={{ display: "contents" }}><span>/</span><A href={c.href}>{c.label}</A></span>))}
          </nav>
        )}
        {media ? (
          <div className="gm-phero-grid">
            <div>{copy}</div>
            <Photo media={media} tone={tone} priority reveal={false} />
          </div>
        ) : copy}
      </div>
    </section>
  );
}

export function CTA({ title = "See GMIS running for your institution.", lead = "Book a walkthrough with our team, or apply to have your portal provisioned. We'll help you migrate your existing records." }: { title?: string; lead?: string }) {
  return (
    <section className="gm-section tight">
      <div className="gm-wrap">
        <div className="gm-cta" data-reveal="zoom">
          {[360, 560, 760].map((s, i) => <span key={s} className="ring" style={{ width: s, height: s, animationDelay: `${i * -2.6}s` }} />)}
          <div className="gm-rel">
            <h2 className="gm-h2" style={{ maxWidth: 720, margin: "0 auto" }}>{title}</h2>
            <p className="gm-lead gm-center" style={{ marginTop: 16 }}>{lead}</p>
            <div className="gm-hero-ctas">
              <A href="/contact" className="gm-btn primary lg">Book a demo <Arrow /></A>
              <A href="/register" className="gm-btn ghost lg">Apply to onboard</A>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ── Nav ────────────────────────────────────────────────────
type MegaItem = { href: string; title: string; desc: string; icon: IconName; tone: Tone };
function Mega({ items, narrow }: { items: MegaItem[]; narrow?: boolean }) {
  return (
    <div className="gm-mega">
      <div className={`gm-mega-in gm-glass ${narrow ? "narrow" : ""}`}>
        {items.map((it) => (
          <A key={it.href} href={it.href}>
            <Ico name={it.icon} tone={it.tone} size={18} />
            <span><strong>{it.title}</strong><span>{it.desc}</span></span>
          </A>
        ))}
      </div>
    </div>
  );
}

const MENU: { label: string; href: string; mega?: MegaItem[]; narrow?: boolean }[] = [
  { label: "Product", href: "/product" },
  { label: "Features", href: "/features", mega: NAV.features },
  { label: "Solutions", href: "/solutions", mega: NAV.solutions },
  { label: "Who it's for", href: "/for/students", mega: NAV.roles.map((r) => ({ ...r, desc: r.desc })), narrow: true },
  { label: "Security", href: "/security" },
  { label: "Pricing", href: "/pricing" },
  { label: "Resources", href: "/resources" },
];

function Nav({ stuck, path }: { stuck: boolean; path: string }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<string | null>(null);
  useEffect(() => { setOpen(false); setGroup(null); }, [path]);
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { html.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [open]);
  const isOn = (href: string) => href !== "/" && path.startsWith(href.split("/").slice(0, 2).join("/"));
  let i = 0;
  return (
    <>
      <header className={`gm-nav ${stuck ? "stuck" : ""} ${open ? "menu-open" : ""}`}>
        <div className="gm-wrap">
          <div className="gm-navring">
            <span className="gm-navring-glow" aria-hidden />
            <span className="gm-navring-line" aria-hidden />
            <div className="gm-nav-in">
              <A href="/" className="gm-logo" aria-label="GMIS home">
                <span style={{ width: 36, height: 36, overflow: "hidden", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  <Image source={LOGO} style={{ width: 54, height: 54 }} resizeMode="contain" accessibilityIgnoresInvertColors />
                </span>
                GMIS
              </A>
              <ul className="gm-menu">
                {MENU.map((it) => (
                  <li key={it.label} className={isOn(it.href) ? "on" : ""}>
                    <A href={it.href}>
                      {it.label}
                      {it.mega && <span className="caret"><Icon name="ui-down" size={14} color={m.muted} /></span>}
                    </A>
                    {it.mega && <Mega items={it.mega} narrow={it.narrow} />}
                  </li>
                ))}
              </ul>
              <div className="gm-nav-cta">
                <A href="/find-school" className="gm-btn ghost sm hide-m">Sign in</A>
                <A href="/contact" className="gm-btn primary sm">Book a demo</A>
                <button className={`gm-burger ${open ? "x" : ""}`} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                  <i /><i />
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className={`gm-mnav-bg ${open ? "open" : ""}`} onClick={() => setOpen(false)} aria-hidden />
      <nav className={`gm-mnav gm-glass ${open ? "open" : ""}`} aria-label="Menu" aria-hidden={!open}>
        {MENU.map((it) => it.mega ? (
          <div key={it.label} className={`gm-mnav-group ${group === it.label ? "on" : ""}`} style={{ ["--i" as any]: i++ }}>
            <button className="gm-mnav-row" aria-expanded={group === it.label} onClick={() => setGroup((g) => (g === it.label ? null : it.label))}>
              <span>{it.label}</span>
              <span className="caret"><Icon name="ui-down" size={16} color={m.muted} /></span>
            </button>
            <div className="gm-mnav-sub">
              <div>
                {it.mega.map((x) => (
                  <A key={x.href} href={x.href}>
                    <Ico name={x.icon} tone={x.tone} size={16} />
                    <span>{x.title}</span>
                  </A>
                ))}
                <A href={it.href} className="all">View all <Arrow /></A>
              </div>
            </div>
          </div>
        ) : (
          <A key={it.label} href={it.href} className={`gm-mnav-row ${isOn(it.href) ? "on" : ""}`} style={{ ["--i" as any]: i++ }}>
            <span>{it.label}</span>
            <Icon name="ui-forward" size={16} color={m.muted} />
          </A>
        ))}
        <div className="gm-mnav-cta" style={{ ["--i" as any]: i++ }}>
          <A href="/find-school" className="gm-btn ghost">Sign in</A>
          <A href="/contact" className="gm-btn primary">Book a demo</A>
        </div>
      </nav>
    </>
  );
}

// ── Footer ─────────────────────────────────────────────────
function Footer() {
  const col = (title: string, links: { href: string; title: string }[]) => (
    <div>
      <h4>{title}</h4>
      <ul>{links.map((l) => <li key={l.href}><A href={l.href}>{l.title}</A></li>)}</ul>
    </div>
  );
  return (
    <footer className="gm-foot">
      <div className="gm-wrap">
        <div className="gm-foot-grid">
          <div>
            <div className="gm-logo" style={{ color: m.white }}>GMIS</div>
            <p style={{ marginTop: 16, maxWidth: 320 }}>
              GRASP Management Information System: one platform for records, academics, attendance, fees and communication, for every level of education.
            </p>
            <div style={{ display: "grid", gap: 8, marginTop: 24 }}>
              <A href={`mailto:${CONTACT.email}`}>{CONTACT.email}</A>
              <A href={CONTACT.waLink}>WhatsApp · {CONTACT.whatsapp}</A>
            </div>
          </div>
          {col("Product", [{ href: "/product", title: "How GMIS works" }, { href: "/features", title: "All features" }, { href: "/security", title: "Security" }, { href: "/pricing", title: "Pricing" }])}
          {col("Features", NAV.features.slice(0, 5))}
          {col("Solutions", NAV.solutions)}
          {col("Company", [{ href: "/resources", title: "Resources & FAQ" }, { href: "/contact", title: "Contact & demo" }, { href: "/register", title: "Apply to onboard" }, { href: "/find-school", title: "Find your school" }])}
        </div>
        <div className="gm-foot-bottom">
          <span>© {new Date().getFullYear()} GMIS · A product of DAMS Technologies</span>
          <span>gmis.app</span>
        </div>
      </div>
    </footer>
  );
}

// ── Shell ──────────────────────────────────────────────────
export function SiteShell({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const [stuck, setStuck] = useState(false);
  const [js, setJs] = useState(false);
  const boot = usePreloader();
  usePrefetchSite(boot !== "on");

  useEffect(() => {
    // Always open a page at the top: the browser's own scroll restoration (and
    // iOS reloading a tab) used to drop visitors mid-page.
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    if (!window.location.hash) window.scrollTo(0, 0);
    setJs(true);
  }, []);

  useEffect(() => {
    // The page scrolls the document (not an inner box) so mobile
    // browsers can shrink their address bar while scrolling.
    const onScroll = () => setStuck(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Re-wire motion on every route change; reset scroll unless jumping to an anchor.
  useEffect(() => {
    const root = rootRef.current, page = pageRef.current;
    if (!root || !page || !js) return;
    if (!window.location.hash) window.scrollTo(0, 0);
    else setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: "smooth" }), 300);
    let cleanup: (() => void) | undefined;
    let alive = true;
    // Scroll effects start once the preloader has handed over (at once on later pages).
    whenSiteReady().then(() => alive ? initMotion(page, window) : null)
      .then((fn) => { if (!fn) return; if (alive) cleanup = fn; else fn(); });
    return () => { alive = false; cleanup?.(); };
  }, [path, js]);

  return (
    <div ref={rootRef} className={`gm-root ${js ? "gm-js" : ""} ${boot === "on" ? "gm-booting" : "gm-ready"}`}>
      <link rel="stylesheet" href={FONT_HREF} />
      <style dangerouslySetInnerHTML={{ __html: SITE_CSS + BOOT_CSS }} />
      <Preloader phase={boot} />
      <div className="gm-progress" />
      <Nav stuck={stuck} path={path} />
      <main ref={pageRef} key={path} className="gm-page">{children}</main>
      <Footer />
    </div>
  );
}
