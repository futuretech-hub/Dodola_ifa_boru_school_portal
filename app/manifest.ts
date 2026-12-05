import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dodola Ifa Boru School Portal",
    short_name: "Dodola Ifa Boru",
    description: "The digital school portal for Dodola Ifa Boru Special Boarding School.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#eef6ff",
    theme_color: "#06275d",
    orientation: "any",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
