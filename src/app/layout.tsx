import type { Metadata } from "next";
import { Inter, Sora } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const sora = Sora({ subsets: ["latin"], variable: "--font-sora", weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "Copperline — get paid without the awkward phone calls", template: "%s · Copperline" },
  description:
    "Copperline watches your QuickBooks invoices and automatically follows up on overdue balances, so electrical contractors get paid without chasing.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${sora.variable}`}>
      <body>{children}</body>
    </html>
  );
}
