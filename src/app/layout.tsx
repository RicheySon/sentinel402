import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sentinel402 — On-Chain Spend Firewall for x402 AI Agents on Stellar",
  description:
    "Soroban policy vault that limits what an AI agent key can spend on HTTP 402 payments: per-transaction and daily caps, merchant allowlist, session expiry, owner kill-switch, and a getEvents dashboard. Stellar Testnet.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#07090f] text-slate-100 antialiased selection:bg-emerald-500/30">
        {children}
      </body>
    </html>
  );
}
