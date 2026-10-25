import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans, Sora } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const body = Plus_Jakarta_Sans({ variable: "--font-body", subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"] });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin", "latin-ext"], weight: ["500"] });
const display = Sora({ variable: "--font-display", subsets: ["latin", "latin-ext"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: "Opti",
  description: "Homework help, notebook, study time and timetable.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#060307",
};

// MathJax reads this config when its script loads, then tells Prose it is ready.
const MATHJAX_CONFIG = `window.MathJax = {
  tex: { inlineMath: [['$', '$'], ['\\\\(', '\\\\)']], displayMath: [['$$', '$$'], ['\\\\[', '\\\\]']] },
  svg: { fontCache: 'global' },
  startup: { typeset: false, ready() { MathJax.startup.defaultReady(); document.dispatchEvent(new Event('mathjax-ready')); } }
};`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${mono.variable} ${display.variable}`}>
      <body>
        {children}
        <Script id="mathjax-config" strategy="beforeInteractive">{MATHJAX_CONFIG}</Script>
        <Script src="https://cdnjs.cloudflare.com/ajax/libs/mathjax/3.2.2/es5/tex-svg-full.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
