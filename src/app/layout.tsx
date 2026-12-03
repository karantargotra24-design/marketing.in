import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ScapeMedia Growth OS", template: "%s · ScapeMedia Growth OS" },
  description: "CRM, AI agents, campaigns and automation for ScapeMedia and its clients.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0a0a0a" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const dark = (await cookies()).get("theme")?.value === "dark";
  return (
    <html lang="en-IN" className={dark ? "dark" : undefined}>
      <body className="min-h-screen bg-bg font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
