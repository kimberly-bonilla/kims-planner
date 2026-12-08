import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { APP_NAME, APP_TAGLINE } from "@kims-planner/core";
import "./globals.css";

// Fonts are self-hosted (latin subset, from Fontsource 5.3.1, SIL OFL — see ./fonts/OFL-*.txt)
// so builds never download from Google Fonts. next/font/google crashed CI when Google
// returned font URLs without a file extension.
const dmSans = localFont({
  src: "./fonts/dm-sans-latin-wght-normal.woff2",
  weight: "100 1000",
  style: "normal",
  variable: "--font-dm-sans",
  display: "swap",
});
const cormorant = localFont({
  src: [
    { path: "./fonts/cormorant-garamond-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/cormorant-garamond-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/cormorant-garamond-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-cormorant",
  display: "swap",
});
// DES-1: script is for brand moments only (wordmark, month names, empty states).
const pinyon = localFont({
  src: "./fonts/pinyon-script-latin-400-normal.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-pinyon",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: APP_TAGLINE,
  applicationName: APP_NAME,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FAF6F1", // eslint-disable-line no-restricted-syntax -- browser chrome colour must be a literal
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${dmSans.variable} ${cormorant.variable} ${pinyon.variable}`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
