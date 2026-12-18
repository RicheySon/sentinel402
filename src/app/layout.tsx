import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sentinel402 — On-Chain Spend Firewall for x402 & MPP AI Agents on Stellar",
  description:
    "Non-custodial Soroban Protocol 30 policy firewall, delegated agent session keys, millisecond TTLs, instant kill-switch, and live getEvents Spend Observatory on Stellar Testnet.",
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
