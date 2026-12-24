import type { Metadata, Viewport } from "next";
import { Cairo, JetBrains_Mono, Outfit, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], variable: "--font-display", weight: ["500", "600", "700"] });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-body", weight: ["400", "500", "600", "700"] });
const cairo = Cairo({ subsets: ["arabic", "latin"], variable: "--font-arabic", weight: ["400", "600", "700"] });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", weight: ["400", "500"] });

export const viewport: Viewport = {
  themeColor: "#070B14",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: "نوفا الذكي — التحكم العائم في ويندوز والألعاب",
  description:
    "شريط أوامر عائم ذكي للتحكم في ويندوز والألعاب والرسم عبر Gemini وجسر WebSocket محلي.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "نوفا الذكي",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ar"
      dir="rtl"
      className={`${outfit.variable} ${jakarta.variable} ${cairo.variable} ${mono.variable} dark`}
    >
      <body className="min-h-screen bg-[#060912] text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
