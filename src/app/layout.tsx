import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="uk">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body className="font-sans bg-[#F4F7FA] text-slate-900 antialiased selection:bg-brand-100 selection:text-brand-900">
        {children}
      </body>
    </html>
  );
}
