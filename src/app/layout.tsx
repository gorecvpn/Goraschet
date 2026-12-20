import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SwRegister } from "@/components/SwRegister";
import { themeScript } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: { default: "ГораСчёт — учёт рассрочки", template: "%s · ГораСчёт" },
  description: "Учёт рассрочки без процентов и штрафов: договоры, график платежей, кассы, должники и напоминания.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "ГораСчёт", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#16A34A" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1a13" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <SwRegister />
      </body>
    </html>
  );
}
