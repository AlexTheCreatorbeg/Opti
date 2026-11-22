import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Poppins } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const body = Inter({ variable: "--font-body", subsets: ["latin", "latin-ext"] });
// Only the "opti" wordmark next to the logo uses it.
const brand = Poppins({ variable: "--font-brand", subsets: ["latin"], weight: ["600"] });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin", "latin-ext"], weight: ["500"] });

export const metadata: Metadata = {
  title: "Opti",
  description: "Homework help, revision, study time and timetable.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FFFFFF",
};

// MathJax reads this config when its script loads, then tells Prose it is ready.
// Macros: the Lithuanian tg/ctg names, so \tg works as well as \operatorname{tg}.
const MATHJAX_CONFIG = `window.MathJax = {
  tex: { inlineMath: [['$', '$'], ['\\\\(', '\\\\)']], displayMath: [['$$', '$$'], ['\\\\[', '\\\\]']], macros: { tg: '\\\\operatorname{tg}', ctg: '\\\\operatorname{ctg}', arctg: '\\\\operatorname{arctg}', arcctg: '\\\\operatorname{arcctg}' } },
  svg: { fontCache: 'global' },
  startup: { typeset: false, ready() { MathJax.startup.defaultReady(); document.dispatchEvent(new Event('mathjax-ready')); } }
};`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${mono.variable} ${brand.variable}`}>
      <body>
        {children}
        <Script id="mathjax-config" strategy="beforeInteractive">{MATHJAX_CONFIG}</Script>
        <Script src="https://cdnjs.cloudflare.com/ajax/libs/mathjax/3.2.2/es5/tex-svg-full.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
