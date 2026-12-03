import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kairos — Every rupee, a moment closer.",
  description: "Money measured in time. Save first, see one honest number, and watch your goals move closer.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/brand/icon-64.png", apple: "/brand/icon-180.png" },
  appleWebApp: { capable: true, title: "Kairos", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#150B17",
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
