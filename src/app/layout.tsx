import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ArchiveProvider } from "@/context/ArchiveContext";
import { SiteHeader } from "@/components/layout/SiteHeader";

export const metadata: Metadata = {
  title: { default: "Liner: your complete Last.fm listening history, annotated", template: "%s | Liner" },
  description:
    "Import every scrobble from your Last.fm account and explore rankings, weekly charts and listening statistics calculated from your own history. No account, no database: your data stays in your browser.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#F5F6F8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ArchiveProvider>
          <SiteHeader />
          <main>{children}</main>
          <footer className="mx-auto mt-24 max-w-6xl border-t border-line px-4 py-8 text-sm text-muted sm:px-6">
            <p>
              Liner is an independent project and is not affiliated with Last.fm. Listening data comes from the public Last.fm API and is
              stored only in your browser.
            </p>
          </footer>
        </ArchiveProvider>
      </body>
    </html>
  );
}
