import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PwaTools } from "@/components/PwaTools";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Dodola Ifa Boru School Portal",
    template: "%s | Dodola Ifa Boru",
  },
  description:
    "The digital school portal for Dodola Ifa Boru Special Boarding School.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/images/school-logo.png",
    apple: "/images/school-logo.png",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `(() => { try { const saved = localStorage.getItem("dodola-theme"); const preferred = saved === "dark" || saved === "light" ? saved : (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); document.documentElement.dataset.theme = preferred; } catch (_) {} })();` }} />
      </head>
      <body>{children}<PwaTools /></body>
    </html>
  );
}
