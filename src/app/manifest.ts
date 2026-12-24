import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "نوفا الذكي — التحكم العائم في ويندوز والألعاب",
    short_name: "نوفا الذكي",
    description:
      "شريط أوامر عائم ذكي للتحكم في ويندوز والألعاب والرسم عبر Gemini وجسر WebSocket محلي.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#070B14",
    theme_color: "#070B14",
    icons: [
      {
        src: "/pwa-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
