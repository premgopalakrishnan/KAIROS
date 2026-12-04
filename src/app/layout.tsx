import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kairos · a moment closer to your goal",
  description: "Money, shown as time. A budget that looks after itself, and time banked for every rupee you save.",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/brand/mark.svg", type: "image/svg+xml" }, { url: "/brand/icon-64.png", sizes: "64x64" }], apple: "/brand/icon-180.png" },
  appleWebApp: { capable: true, title: "Kairos", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F2ECF3" }, { media: "(prefers-color-scheme: dark)", color: "#0B070D" }],
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className="h-full">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Manrope:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
