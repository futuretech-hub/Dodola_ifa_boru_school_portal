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
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/icon-192.png",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>{children}<PwaTools /></body>
    </html>
  );
}
