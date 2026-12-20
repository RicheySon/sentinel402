import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SENTINEL_CONFIG, shortAddr } from "@/lib/config";
import { BrandMark } from "./SiteNav";

const columns = [
  {
    title: "Product",
    links: [
      { label: "Live observatory", href: "/dashboard" },
      { label: "How it works", href: "/#how" },
      { label: "Policy reason codes", href: "/#policy" },
      { label: "Scope notes", href: "/#scope" },
    ],
  },
  {
    title: "Build",
    links: [
      { label: "Documentation", href: "/docs" },
      { label: "Quickstart", href: "/docs#quickstart" },
      { label: "Architecture", href: "/docs#architecture" },
      { label: "Contract on Stellar Expert", href: `${SENTINEL_CONFIG.explorerBaseUrl}/contract/${SENTINEL_CONFIG.contractId}` },
    ],
  },
];

export default function SiteFooter() {
  return (
    <footer className="mt-[80px] pb-10 md:mt-[120px]">
      <div className="container-x">
        <div className="card-tint overflow-hidden px-6 py-12 md:px-12 md:py-16">
          <div className="grid gap-12 md:grid-cols-[1.2fr_1fr_1fr]">
            <div>
              <div className="flex items-center gap-3">
                <BrandMark size={32} />
                <span className="text-[17px] font-medium tracking-[0.01em] text-ink">Sentinel402</span>
              </div>
              <p className="body-copy mt-5 max-w-[320px] text-ink/70">
                A spending firewall for autonomous agents. Limits live on-chain, so a bad prompt
                never becomes a bad payout.
              </p>
              <p className="small-copy mt-6 text-ink/50">
                Contract · <span className="mono">{shortAddr(SENTINEL_CONFIG.contractId, 6)}</span>
              </p>
            </div>

            {columns.map((col) => (
              <div key={col.title}>
                <p className="eyebrow text-ink/45">{col.title}</p>
                <ul className="mt-5 space-y-3">
                  {col.links.map((link) => {
                    const external = link.href.startsWith("http");
                    return (
                      <li key={link.label}>
                        {external ? (
                          <a
                            href={link.href}
                            target="_blank"
                            rel="noreferrer"
                            className="small-copy inline-flex items-center gap-1.5 text-ink/75 transition-colors hover:text-signal"
                          >
                            {link.label}
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                        ) : (
                          <Link
                            href={link.href}
                            className="small-copy text-ink/75 transition-colors hover:text-signal"
                          >
                            {link.label}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          <div className="hairline mt-12" />

          <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <p className="caption text-ink/45">
              Built for Stellar Hacks: Full Orbit · Testnet only · MIT licensed
            </p>
            <p className="caption text-ink/45">Spend less. Prove more.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
