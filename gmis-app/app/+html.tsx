/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */
// ============================================================
// GMIS — Web HTML shell (static export only; not used on native)
//  · viewport-fit=cover: the app draws edge to edge on notched
//    iPhones; screens pad themselves with safe-area insets.
//  · "Add to Home Screen" opens full screen, with no browser bar.
//  · Public pages (marketing site) scroll the document itself, so
//    mobile browsers can shrink their address bar while scrolling.
// Touch screens: form fields are at least 16px, otherwise iOS Safari
// zooms the page in on focus and leaves it zoomed (sign-in, register).
// No inline <script> here: the CSP only allows Expo's hydration
// script by hash (see vercel.json).
// ============================================================
import type { ReactNode } from "react";
import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import { light } from "@/theme/tokens";

const CSS = `
html,body{background:${light.bg.primary}}
html{-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent}
html:has(.gm-root),html:has(.gm-root) body{height:auto;min-height:100%;overflow:visible;background:${light.bg.card}}
html:has(.gm-root) body{overflow-x:clip}
html:has(.gm-root) #root{height:auto;min-height:100%;display:block}
@media (pointer:coarse){input,textarea,select{font-size:max(16px,1em)!important}}
html:has(#gm-app),html:has(#gm-app) body{height:auto;min-height:100%;overflow:visible;overflow-x:clip;background:${light.bg.primary}}
html:has(#gm-app) #root{height:auto;min-height:100%}
`;

export default function Root({ children }: { children: ReactNode }) {
  // Expo injects its bundle scripts, preloads and hydration flag through these.
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();
  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content={light.bg.primary} />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/icon-180.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="GMIS" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
