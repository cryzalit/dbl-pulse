import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ДБЛ Пульс — Стратегічний моніторинг ПМГ | КНП «Долинська БЛ»",
  description:
    "Аналітична панель керівника КНП «Долинська багатопрофільна лікарня»: порівняння з ТОП-5 кластерними лікарнями Івано-Франківської області",
  icons: {
    icon: "/icon.svg",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk" className={inter.variable}>
      <body className="font-sans bg-[#F4F7FA] text-slate-900 antialiased selection:bg-brand-100 selection:text-brand-900">
        {children}
      </body>
    </html>
  );
}
