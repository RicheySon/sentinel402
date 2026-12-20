import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sentinel402 — A spending firewall for agent payments",
  description:
    "Sentinel402 is an on-chain spending policy vault for AI agents that pay HTTP 402 APIs on Stellar. Per-transaction caps, a rolling 24h budget, merchant allowlists, session expiry and an owner kill-switch — enforced by a Soroban contract before a single stroop moves.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=JetBrains+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-paper text-ink antialiased">{children}</body>
    </html>
  );
}
