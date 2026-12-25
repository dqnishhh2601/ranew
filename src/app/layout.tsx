import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Hydrated } from "@/components/Hydrated";

export const metadata: Metadata = {
  title: { default: "Ranew", template: "%s · Ranew" },
  description: "Neighbours caring for community cats together.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0d2b2b",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-ember-600 focus:px-4 focus:py-3 focus:text-white"
        >
          Skip to content
        </a>
        {children}
        <Hydrated />
      </body>
    </html>
  );
}
