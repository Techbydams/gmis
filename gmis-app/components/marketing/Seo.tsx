/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// One place for search and social metadata on the public site. React 19
// hoists <title>, <meta> and <link> into <head>, and Expo's static export
// writes them into each page's HTML, so crawlers and link previews (WhatsApp,
// LinkedIn, X) see them without running JavaScript.
//   <Seo title="Pricing — GMIS" description="…" path="/pricing" />

export const SITE_URL  = "https://gmis.app";
export const SITE_NAME = "GMIS";
const OG_IMAGE = `${SITE_URL}/og/gmis-og.jpg`;

type JsonLd = Record<string, unknown>;

export function Seo({ title, description, path, image = OG_IMAGE, type = "website", jsonLd, noindex }: {
  title: string; description: string; path: string; image?: string; type?: string; jsonLd?: JsonLd | JsonLd[]; noindex?: boolean;
}) {
  const url = `${SITE_URL}${path === "/" ? "" : path}`;
  const crumbs = breadcrumbs(path, title);
  const blocks = [...(Array.isArray(jsonLd) ? jsonLd : jsonLd ? [jsonLd] : []), ...(crumbs ? [crumbs] : [])];
  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      <meta name="robots" content={noindex ? "noindex, nofollow" : "index, follow, max-image-preview:large"} />
      <meta property="og:type" content={type} />
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={image} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:locale" content="en" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={image} />
      {blocks.map((b, i) => (
        // Data block, not script: the CSP never executes application/ld+json.
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(b).replace(/</g, "\\u003c") }} />
      ))}
    </>
  );
}

const SECTION: Record<string, string> = { features: "Features", solutions: "Solutions", for: "Who it's for" };

/** BreadcrumbList for nested pages (/features/x, /solutions/x, /for/x). */
function breadcrumbs(path: string, title: string): JsonLd | null {
  const parts = path.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const items = [
    { name: "Home", url: SITE_URL },
    ...(SECTION[parts[0]] && parts[0] !== "for" ? [{ name: SECTION[parts[0]], url: `${SITE_URL}/${parts[0]}` }] : []),
    { name: title.replace(/\s+—\s+GMIS$/, ""), url: `${SITE_URL}${path}` },
  ];
  return {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: it.url })),
  };
}

/** Home-page structured data: organisation, website and the product itself. */
export const HOME_JSON_LD: JsonLd[] = [
  {
    "@context": "https://schema.org", "@type": "Organization",
    name: "GMIS", alternateName: "GRASP Management Information System",
    url: SITE_URL, logo: `${SITE_URL}/icons/icon-512.png`,
    parentOrganization: { "@type": "Organization", name: "DAMS Technologies" },
  },
  { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
  {
    "@context": "https://schema.org", "@type": "SoftwareApplication",
    name: "GMIS", applicationCategory: "EducationalApplication", operatingSystem: "Web, iOS, Android",
    url: SITE_URL,
    description: "School management for nursery, primary and secondary schools, colleges, polytechnics and universities: records, results, attendance, fees and communication, each institution on its own portal.",
    publisher: { "@type": "Organization", name: "DAMS Technologies" },
  },
];
