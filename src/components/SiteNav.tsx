import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const links = [
  { href: "/#product", label: "Product" },
  { href: "/#how", label: "How it works" },
  { href: "/#policy", label: "Policy" },
  { href: "/docs", label: "Docs" },
];

export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="#f73b20"/>
      <path d="M35 17a14 14 0 1 0 1 13v-5H24" stroke="white" strokeWidth="5.5" strokeLinejoin="round"/>
    </svg>
  );
}

export default function SiteNav() {
  return (
    <header className="nav-shell">
      <div className="container-x flex h-[72px] items-center justify-between gap-6">
        <Link href="/" className="flex items-center gap-3" aria-label="Geton home">
          <BrandMark />
          <span className="text-[17px] font-medium tracking-[0.01em] text-ink">Geton</span>
        </Link>

        <nav className="hidden items-center gap-8 lg:flex" aria-label="Primary">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="small-copy text-ink/70 transition-colors hover:text-signal"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <span className="pill hidden border border-sand text-ink/60 sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-signal" />
            Stellar Testnet
          </span>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-[84px] border border-ink/15 px-5 py-2.5 text-[13px] font-medium tracking-[0.03em] text-ink transition-colors hover:border-signal hover:text-signal"
          >
            Open dashboard
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </header>
  );
}
