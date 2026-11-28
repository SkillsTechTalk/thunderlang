import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";

// Google Analytics 4 measurement ID for thunderlang.dev (public by design; sent in client HTML).
const GA_ID = "G-PMN2LMFM8X";
import "../../compiler/src/react/reading.css";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { siteConfig } from "@/lib/site";
import { EcosystemHandoff } from "@/components/EcosystemHandoff";
import { JsonLd, SITE_GRAPH } from "@/components/JsonLd";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    // Short enough that search results show it whole: "Thunder" first (what people type), ThunderLang in every
    // page's suffix, so the two names stay tied together.
    default: "Thunder™ | The Human Programming Language",
    template: "%s | ThunderLang™",
  },
  description: siteConfig.metaDescription,
  keywords: [...siteConfig.keywords],
  authors: [{ name: "SkillsTech" }],
  creator: "SkillsTech",
  publisher: "SkillsTech",
  applicationName: "ThunderLang™",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteConfig.url,
    siteName: "ThunderLang™",
    title: "Thunder™: One Language. Every Ecosystem.",
    description: siteConfig.metaDescription,
  },
  twitter: {
    card: "summary_large_image",
    title: "Thunder™: One Language. Every Ecosystem.",
    description: siteConfig.metaDescription,
    creator: siteConfig.twitter,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large" },
  },
  category: "technology",
};

export const viewport: Viewport = {
  themeColor: "#05070E",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable}`}>
      <body className="min-h-screen font-sans">
        <JsonLd data={SITE_GRAPH} />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-gold-300 focus:px-4 focus:py-2 focus:text-ink-950"
        >
          Skip to main content
        </a>
        <Header />
        <main id="main">{children}</main>
        <Footer />
        <Analytics />
        <SpeedInsights />
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
          strategy="afterInteractive"
        />
        <Script id="ga4" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');`}
        </Script>
        <EcosystemHandoff />
      </body>
    </html>
  );
}
