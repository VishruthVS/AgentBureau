import type { Metadata } from "next";
import "./globals.css";
import { Nav } from "@/components/nav";

export const metadata: Metadata = {
  title: "AgentBureau — evidence-backed due diligence",
  description:
    "Evidence-backed due diligence reports with Hedera payments and Tachi proof anchoring.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        <Nav />
        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">{children}</main>
        <footer className="mx-auto w-full max-w-6xl px-4 pb-10 text-xs text-slate-500 sm:px-6 lg:px-8">
          Hedera testnet only · Tachi Signet test assets have no monetary value · Not financial advice
        </footer>
      </body>
    </html>
  );
}
