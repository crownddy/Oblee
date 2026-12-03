import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Oblee",
    short_name: "Oblee",
    description: "Discover parties, concerts, festivals and owambe across Nigeria.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0b0b12",
    theme_color: "#6a47f5",
    icons: [
      {
        src: "/brand/mark.png",
        sizes: "99x120",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
