import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  Gauge,
  ListChecks,
  Power,
  Receipt,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import { SENTINEL_CONFIG, shortAddr } from "@/lib/config";

const stats = [
  { value: "0 XLM", label: "Lost to blocked attempts" },
  { value: "14", label: "Contract tests, all green" },
  { value: "7", label: "Policy reason codes" },
  { value: "100%", label: "Rules enforced on-chain" },
];

const rules = [
  {
    icon: Gauge,
    title: "Per-transaction cap",
    copy: "A hard ceiling on every single payment. A 25 XLM spike against a 10 XLM cap never leaves the vault.",
    tint: "rgba(247, 59, 32, 0.05)",
    accent: "#f73b20",
    tag: "Code 10",
  },
  {
    icon: Clock,
    title: "Rolling 24h budget",
    copy: "The vault tracks spend across the day. Hit the budget and the next request stops at the door.",
    tint: "rgba(71, 126, 233, 0.07)",
    accent: "#477ee9",
    tag: "Code 11",
  },
  {
    icon: ListChecks,
    title: "Merchant allowlist",
    copy: "Only payees you name can be paid. An unlisted address is rejected on-chain before any tokens move.",
    tint: "rgba(251, 45, 84, 0.06)",
    accent: "#fb2d54",
    tag: "Code 9",
  },
  {
    icon: Power,
    title: "Instant kill-switch",
    copy: "One owner transaction freezes the agent session. Every spend fails until you say otherwise.",
    tint: "rgba(52, 199, 113, 0.08)",
    accent: "#34c771",
    tag: "Code 7",
  },
  {
    icon: Sparkles,
    title: "Owner escalation",
    copy: "Payments above the per-tx cap can wait for approval. The owner signs, the vault settles, the receipt proves it.",
    tint: "rgba(245, 255, 187, 0.7)",
    accent: "#360802",
    tag: "Approval flow",
  },
  {
    icon: ShieldCheck,
    title: "Replay shield",
    copy: "Every request carries a 32-byte id. Submit the same id twice and the contract blocks the duplicate.",
    tint: "rgba(188, 255, 187, 0.55)",
    accent: "#360802",
    tag: "Code 12",
  },
];

const steps = [
  {
    n: "01",
    title: "Ask",
    copy: "The agent requests a resource. The merchant answers 402 Payment Required with X-Payment-* headers: payee, amount, asset, request id.",
  },
  {
    n: "02",
    title: "Check",
    copy: "The client middleware simulates check_policy for zero fees. No transaction yet, just a straight answer from the contract.",
  },
  {
    n: "03",
    title: "Settle",
    copy: "guarded_spend moves XLM to the merchant and emits spend_approved. If a rule fails, nothing moves and spend_blocked records why.",
  },
  {
    n: "04",
    title: "Verify",
    copy: "The client retries with X-Payment-Receipt. The merchant checks the transaction on Soroban RPC and returns 200 only for a matching approval.",
  },
];

const reasonCodes = [
  { code: "6", label: "Global freeze active", tone: "coral" },
  { code: "7", label: "Agent frozen by kill-switch", tone: "coral" },
  { code: "8", label: "Session expired", tone: "coral" },
  { code: "9", label: "Merchant not allowlisted", tone: "coral" },
  { code: "10", label: "Per-transaction cap exceeded", tone: "cobalt" },
  { code: "11", label: "24h budget exceeded", tone: "cobalt" },
  { code: "12", label: "Duplicate request id", tone: "coral" },
  { code: "13", label: "Insufficient vault balance", tone: "coral" },
];

const scopeNotes = [
  {
    title: "Testnet only",
    copy: "The vault holds the native XLM SAC on Stellar Testnet. initialize accepts any SAC token address, but nothing here is audited for mainnet custody.",
  },
  {
    title: "Ordinary agent keys",
    copy: "The agent is a regular Stellar account. The contract calls require_auth and then applies stored policy. No custom account, no delegated signers.",
  },
  {
    title: "Ledger-time expiry",
    copy: "Sessions and the 24h window are stored in milliseconds, while ledger close time is whole seconds. Expiry is enforced at ledger-close precision.",
  },
  {
    title: "Stateless demo merchant",
    copy: "The demo merchant verifies receipts on-chain but does not record used receipts. A valid receipt can be presented again.",
  },
  {
    title: "Open sandbox",
    copy: "Sandbox buttons sign with Testnet-only keys held by the server, so anyone can press them. They only move Testnet XLM inside the demo vault.",
  },
  {
    title: "Polling, not streaming",
    copy: "The dashboard reads Soroban RPC every 15 seconds. Events are real and verifiable, but this is not a push feed.",
  },
];

const codeTone: Record<string, React.CSSProperties> = {
  coral: { background: "#fde7e6", color: "#a8180a" },
  cobalt: { background: "#e9f0ff", color: "#2557c7" },
};

function SectionLabel({ index, label }: { index: string; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="caption numeral text-signal">{index}</span>
      <span className="h-px w-8 bg-sand" />
      <span className="eyebrow text-ink/45">{label}</span>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-paper">
      <SiteNav />

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute -right-40 -top-24 h-[520px] w-[520px] rounded-full"
          style={{ background: "rgba(253, 237, 234, 0.9)" }}
        />
        <div
          className="pointer-events-none absolute right-[28%] top-[52%] h-[260px] w-[260px] rounded-full"
          style={{ background: "rgba(245, 255, 187, 0.55)" }}
        />
        <div className="container-x relative pb-16 pt-16 md:pb-24 md:pt-24">
          <div className="grid items-center gap-14 lg:grid-cols-[1.25fr_0.9fr]">
            <div className="animate-rise">
              <div className="pill border border-sand bg-white/70 text-ink/70">
                <span className="h-1.5 w-1.5 rounded-full bg-signal" />
                On-chain spending policy for x402 agents
              </div>

              <h1 className="display-xl mt-8 text-ink">
                Give agents
                <br />
                a <span className="text-signal">budget.</span>
                <br />
                Keep the keys.
              </h1>

              <p className="subheading mt-8 max-w-[540px] text-ink/75">
                Sentinel402 is a Soroban vault that limits what an AI agent can spend on HTTP 402
                payments. Caps, allowlists and a kill-switch, checked before a single stroop moves.
              </p>

              <div className="mt-10 flex flex-wrap items-center gap-4">
                <Link href="/dashboard" className="btn-primary">
                  Open the live dashboard
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link href="#how" className="ghost-link">
                  See how it works
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>

              <p className="caption mt-8 text-ink/45">
                Live contract · <span className="mono">{shortAddr(SENTINEL_CONFIG.contractId, 8)}</span>
              </p>
            </div>

            {/* Policy preview card stack */}
            <div className="relative mx-auto w-full max-w-[440px] animate-rise [animation-delay:120ms]">
              <div
                className="absolute -left-6 -top-8 h-24 w-24 rounded-full"
                style={{ background: "rgba(188, 255, 187, 0.75)" }}
              />
              <div
                className="absolute -bottom-10 -right-4 h-32 w-32 rounded-full"
                style={{ background: "rgba(247, 59, 32, 0.08)" }}
              />

              <div className="card-lift relative p-6 pb-36">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="eyebrow text-ink/45">Agent session</p>
                    <p className="heading-sm mt-2 text-ink">x402bot</p>
                  </div>
                  <span className="pill bg-[rgba(52,199,113,0.14)] text-[#157a41]">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald" />
                    Active
                  </span>
                </div>

                <div className="mt-7 grid grid-cols-2 gap-3">
                  <div className="field-tint p-4">
                    <p className="caption text-ink/50">Per-tx cap</p>
                    <p className="heading-sm numeral mt-2 text-ink">10 <span className="caption text-ink/50">XLM</span></p>
                  </div>
                  <div className="field-tint p-4">
                    <p className="caption text-ink/50">24h budget</p>
                    <p className="heading-sm numeral mt-2 text-ink">100 <span className="caption text-ink/50">XLM</span></p>
                  </div>
                </div>

                <div className="mt-5 rounded-2xl bg-linen p-4">
                  <div className="flex items-center justify-between">
                    <p className="caption text-ink/60">Today&apos;s spend</p>
                    <p className="caption numeral text-ink">0.5 / 100 XLM</p>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white">
                    <div className="h-full w-[4%] rounded-full bg-signal" />
                  </div>
                  <p className="caption mt-3 text-ink/50">Allowlist · 1 merchant · expires in 23h</p>
                </div>

                <div className="mt-5 flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-signal" />
                  <p className="small-copy text-ink/65">Every attempt emits a signed event.</p>
                </div>
              </div>

              <div
                className="card-lift absolute -bottom-12 -left-4 w-[240px] p-4 md:-left-10"
                style={{ animation: "drift 9s ease-in-out infinite" }}
              >
                <div className="flex items-center justify-between">
                  <span className="pill bg-[rgba(251,45,84,0.1)] text-coral">Blocked</span>
                  <span className="caption mono text-ink/45">Code 9</span>
                </div>
                <p className="small-copy mt-3 text-ink">
                  Unlisted merchant
                </p>
                <p className="heading-sm numeral mt-1 text-ink">0 <span className="caption text-ink/50">XLM moved</span></p>
              </div>
            </div>
          </div>

          {/* Stats strip */}
          <div className="mt-28 grid grid-cols-2 gap-8 border-t border-sand pt-10 md:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.label}>
                <p className="heading-lg numeral text-ink">{stat.value}</p>
                <p className="small-copy mt-3 max-w-[180px] text-ink/55">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Product rules */}
      <section id="product" className="scroll-mt-24 py-12 md:py-20">
        <div className="container-x">
          <SectionLabel index="01" label="The rules" />
          <div className="mt-6 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <h2 className="display-lg max-w-[760px] text-ink">
              Six rules. Checked before the money moves.
            </h2>
            <p className="body-copy max-w-[320px] text-ink/60">
              The policy sits in contract storage, not in your agent&apos;s prompt. A jailbreak can
              change the plan; it cannot change the cap.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {rules.map((rule) => (
              <article
                key={rule.title}
                className="group rounded-2xl p-7 transition-transform duration-300 hover:-translate-y-1"
                style={{ background: rule.tint }}
              >
                <div className="flex items-start justify-between">
                  <span
                    className="flex h-11 w-11 items-center justify-center rounded-full"
                    style={{ background: "#ffffff" }}
                  >
                    <rule.icon className="h-5 w-5" style={{ color: rule.accent }} />
                  </span>
                  <span className="caption text-ink/45">{rule.tag}</span>
                </div>
                <h3 className="heading-sm mt-8" style={{ color: rule.accent }}>
                  {rule.title}
                </h3>
                <p className="body-copy mt-4 text-ink/70">{rule.copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-24 py-12 md:py-24">
        <div className="container-x">
          <div className="grid gap-12 lg:grid-cols-[0.85fr_1.15fr]">
            <div className="lg:sticky lg:top-28 lg:self-start">
              <SectionLabel index="02" label="The flow" />
              <h2 className="heading-lg mt-6 text-ink">
                Four steps from
                <br />
                <span className="text-signal">402</span> to settled.
              </h2>
              <p className="body-copy mt-6 max-w-[360px] text-ink/65">
                The agent never holds the owner&apos;s key. The owner keeps the vault, the
                allowlist and the brake.
              </p>
              <Link href="/dashboard" className="ghost-link mt-6">
                Watch it run on Testnet
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <ol className="space-y-4">
              {steps.map((step) => (
                <li key={step.n} className="card-soft flex gap-6 p-6 md:p-8">
                  <span className="heading numeral w-[64px] shrink-0 text-signal">{step.n}</span>
                  <div>
                    <h3 className="heading-sm text-ink">{step.title}</h3>
                    <p className="body-copy mt-3 text-ink/65">{step.copy}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Policy codes */}
      <section id="policy" className="scroll-mt-24 py-12 md:py-20">
        <div className="container-x">
          <div className="card-tint overflow-hidden p-6 md:p-12">
            <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
              <div>
                <SectionLabel index="03" label="The audit trail" />
                <h2 className="heading-lg mt-6 text-ink">
                  Blocked is a
                  <br />
                  <span className="text-signal">reason code.</span>
                </h2>
                <p className="body-copy mt-6 max-w-[380px] text-ink/65">
                  Blocked attempts are still transactions. They emit spend_blocked with a reason,
                  so the refusal is verifiable instead of a log line you have to trust.
                </p>
                <a
                  href={`${SENTINEL_CONFIG.explorerBaseUrl}/contract/${SENTINEL_CONFIG.contractId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="ghost-link mt-6"
                >
                  Inspect the contract
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </div>

              <div className="overflow-hidden rounded-2xl bg-white p-2" style={{ boxShadow: "var(--shadow-lift)" }}>
                <ul>
                  {reasonCodes.map((row, i) => (
                    <li
                      key={row.code}
                      className={`flex items-center justify-between gap-4 px-4 py-4 ${
                        i === 0 ? "" : "border-t border-sand/70"
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <span
                          className="pill numeral w-[42px] justify-center"
                          style={codeTone[row.tone]}
                        >
                          {row.code}
                        </span>
                        <span className="small-copy text-ink">{row.label}</span>
                      </div>
                      <span className="caption hidden text-ink/35 sm:block">spend_blocked</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Honest scope */}
      <section id="scope" className="scroll-mt-24 py-12 md:py-20">
        <div className="container-x">
          <SectionLabel index="04" label="The fine print" />
          <div className="mt-6 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <h2 className="heading-lg max-w-[720px] text-ink">
              What this is, and what it isn&apos;t.
            </h2>
            <p className="body-copy max-w-[320px] text-ink/60">
              No hand-waving. Here is exactly where the edges are.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
            {scopeNotes.map((note) => (
              <div key={note.title} className="border-t border-sand pt-5">
                <h3 className="subheading text-ink">{note.title}</h3>
                <p className="body-copy mt-3 text-ink/60">{note.copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-12 md:py-20">
        <div className="container-x">
          <div className="relative overflow-hidden rounded-2xl bg-linen px-6 py-16 md:px-14 md:py-24">
            <div
              className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full"
              style={{ background: "rgba(245, 255, 187, 0.8)" }}
            />
            <div className="relative">
              <p className="eyebrow text-signal">Ready when your agent is</p>
              <h2 className="display-lg mt-6 max-w-[820px] text-ink">
                Point your agent at the <span className="text-signal">vault.</span>
              </h2>
              <p className="subheading mt-6 max-w-[560px] text-ink/70">
                Press a few buttons, watch real Testnet transactions settle or stop on-chain.
              </p>
              <div className="mt-10 flex flex-wrap items-center gap-4">
                <Link href="/dashboard" className="btn-primary">
                  Open the observatory
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link href="/docs" className="ghost-link">
                  Read the docs
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
