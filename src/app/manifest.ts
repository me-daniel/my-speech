import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "my-speech – Spanish practice",
    short_name: "my-speech",
    start_url: "/",
    display: "standalone",
    background_color: "#faf7f2",
    theme_color: "#0f766e",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
