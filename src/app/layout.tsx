import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kairos · a moment closer to your goal",
  description: "Money, shown as time. A budget that looks after itself, and time banked for every rupee you save.",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/brand/favicon.svg", type: "image/svg+xml" }, { url: "/favicon.ico" }], apple: "/brand/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Kairos", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#2F1B33",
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
        {/* keeps the browser's install prompt for the "Install Kairos" button, even if it fires before the app has loaded */}
        <script dangerouslySetInnerHTML={{ __html: 'window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__kInstall=e;});if("serviceWorker"in navigator&&location.protocol==="https:")window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})});' }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
