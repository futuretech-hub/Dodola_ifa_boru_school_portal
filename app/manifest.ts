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
      { src: "/images/school-logo.png", sizes: "640x640", type: "image/jpeg", purpose: "any" },
    ],
  };
}
