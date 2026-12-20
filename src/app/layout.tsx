import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "../../compiler/src/react/reading.css";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { siteConfig } from "@/lib/site";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import { EcosystemHandoff } from "@/components/EcosystemHandoff";
import { JsonLd, SITE_GRAPH } from "@/components/JsonLd";
import { THEME_COLORS, THEME_SCRIPT } from "@/lib/theme.mjs";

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
    title: "ThunderLang™: Code you can read. Changes you can explain.",
    description: siteConfig.metaDescription,
  },
  twitter: {
    card: "summary_large_image",
    title: "ThunderLang™: Code you can read. Changes you can explain.",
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
  // Both appearances; the head script points every theme-color tag at the one in use.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
  colorScheme: "dark light",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // suppressHydrationWarning: the head script sets data-theme before React loads.
    <html lang="en" className={`${inter.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head>
        {/* Appearance before the first paint: the saved choice, else the device's light or dark setting. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans">
        <JsonLd data={SITE_GRAPH} />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-gold-300 focus:px-4 focus:py-2 focus:text-ink-950"
        >
          Skip to main content
        </a>
        {/* Before the header, so the analytics question is the first thing the keyboard reaches after the skip link.
            It is drawn at the bottom of the screen. */}
        <SiteAnalytics />
        <Header />
        <main id="main">{children}</main>
        <Footer />
        <EcosystemHandoff />
      </body>
    </html>
  );
}
