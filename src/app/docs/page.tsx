import Link from "next/link";
import { ArrowRight, ArrowUpRight, CheckCircle2 } from "lucide-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import { SENTINEL_CONFIG, shortAddr } from "@/lib/config";

export const metadata = {
  title: "Docs — Sentinel402",
  description: "Quickstart, architecture, policy reason codes and honest scope for Sentinel402.",
};

const commands = [
  { cmd: "npm install", note: "Install the dashboard, SDK and test runner." },
  { cmd: "npm run demo:testnet", note: "Deploy a fresh vault and run every flow with real transactions." },
  { cmd: "npm run test:contracts", note: "Cargo tests for the Soroban contract (14 tests)." },
  { cmd: "npm run test:middleware", note: "Header parsing and formatting tests." },
  { cmd: "npm run build", note: "Production Next.js build." },
  { cmd: "npm run dev", note: "Dashboard at localhost:3000." },
];

const reasonRows = [
  { code: "6", label: "Global freeze active" },
  { code: "7", label: "Agent frozen by kill-switch" },
  { code: "8", label: "Session expired" },
  { code: "9", label: "Merchant not allowlisted" },
  { code: "10", label: "Per-transaction cap exceeded" },
  { code: "11", label: "24h budget exceeded" },
  { code: "12", label: "Duplicate request id" },
  { code: "13", label: "Insufficient vault balance" },
  { code: "14", label: "Escalation request not found" },
  { code: "15", label: "Escalation window expired" },
  { code: "16", label: "Escalation already settled" },
];

const architecture = `Agent (own Stellar key)
  │  GET resource
  ▼
Merchant  ──  402 + X-Payment-* headers
  │
  ▼
Client middleware  (src/lib/sentinel-sdk.ts)
  │  simulate check_policy (zero fee)
  │  submit guarded_spend (signed by agent)
  ▼
AgentPolicySmartAccount  (Soroban contract)
  ├─ per-tx cap · 24h budget · allowlist
  ├─ session expiry · kill-switch · global freeze
  ├─ escalation request / owner approval
  └─ events: spend_approved, spend_blocked, …
  │
  ▼
Next.js observatory reads state + getEvents over Soroban RPC`;

const routes = [
  {
    method: "GET",
    path: "/api/x402-merchant",
    copy: "Stateless demo merchant. Answers 402 with payment headers; accepts a receipt only if the transaction contains a matching spend_approved event.",
  },
  {
    method: "GET",
    path: "/api/observatory",
    copy: "Reads vault state and the recent event window from Soroban RPC for the dashboard.",
  },
  {
    method: "POST",
    path: "/api/sandbox",
    copy: "Runs one Testnet flow with server-held demo keys: allowed, unlisted merchant, cap spike, freeze or unfreeze.",
  },
];

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-paper">
      <SiteNav />

      <main className="container-x pt-16">
        <section>
          <div className="pill border border-sand text-ink/60">
            <span className="h-1.5 w-1.5 rounded-full bg-signal" />
            Documentation
          </div>
          <h1 className="display-xl mt-8 max-w-[980px] text-ink">
            Everything, <span className="text-signal">on the record.</span>
          </h1>
          <p className="subheading mt-8 max-w-[620px] text-ink/70">
            Sentinel402 is a Soroban policy vault for agents that pay HTTP 402 APIs on Stellar
            Testnet. Here is how to run it, how it authorizes, and where the edges are.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link href="/dashboard" className="btn-primary">
              Open the observatory
              <ArrowUpRight className="h-4 w-4" />
            </Link>
            <a
              href={`${SENTINEL_CONFIG.explorerBaseUrl}/contract/${SENTINEL_CONFIG.contractId}`}
              target="_blank"
              rel="noreferrer"
              className="ghost-link"
            >
              Contract on Stellar Expert
              <ArrowUpRight className="h-4 w-4" />
            </a>
          </div>
        </section>

        {/* Quickstart */}
        <section id="quickstart" className="scroll-mt-24 pt-24">
          <p className="eyebrow text-ink/45">01 · Quickstart</p>
          <div className="mt-4 grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <h2 className="heading-lg text-ink">Six commands to the vault.</h2>
              <p className="body-copy mt-6 max-w-[380px] text-ink/65">
                Requires Node.js 22 or newer. Rust with wasm32v1-none and Stellar CLI 30.x are
                only needed to test or rebuild the contract.
              </p>
              <p className="small-copy mt-6 text-ink/50">
                No keys or .env needed for the Testnet demo. It deploys a fresh vault with
                Friendbot accounts and exits non-zero if any check fails.
              </p>
            </div>

            <div className="card-lift p-2">
              <ul>
                {commands.map((row, i) => (
                  <li
                    key={row.cmd}
                    className={`flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
                      i === 0 ? "" : "border-t border-sand/70"
                    }`}
                  >
                    <code className="mono text-[13px] text-signal">$ {row.cmd}</code>
                    <span className="small-copy text-ink/50 sm:max-w-[280px] sm:text-right">
                      {row.note}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Architecture */}
        <section id="architecture" className="scroll-mt-24 pt-24">
          <p className="eyebrow text-ink/45">02 · Architecture</p>
          <h2 className="heading-lg mt-4 max-w-[760px] text-ink">
            One vault, one policy, every payment.
          </h2>

          <div className="mt-10 grid gap-6 lg:grid-cols-[1.25fr_0.85fr]">
            <pre className="card-tint overflow-x-auto p-6 font-mono text-[12px] leading-[1.75] text-ink/80 md:p-8">
              {architecture}
            </pre>

            <div className="card-soft p-6 md:p-8">
              <p className="eyebrow text-ink/45">Authorization</p>
              <h3 className="heading-sm mt-4 text-ink">The keys never trade places.</h3>
              <p className="body-copy mt-4 text-ink/65">
                The agent key is an ordinary Stellar account. The contract calls{" "}
                <code className="mono text-[13px] text-ink">agent.require_auth()</code> on spends
                and escalation requests, and{" "}
                <code className="mono text-[13px] text-ink">owner.require_auth()</code> on policy
                changes, freezes, withdrawals and approvals.
              </p>
              <ul className="mt-6 space-y-3">
                {[
                  "No custom account contract, no __check_auth.",
                  "No Protocol 27 delegated signers.",
                  "Owner can withdraw the vault balance at any time.",
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5 small-copy text-ink/70">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Payment flow */}
        <section className="pt-24">
          <p className="eyebrow text-ink/45">03 · Payment flow</p>
          <h2 className="heading-lg mt-4 max-w-[700px] text-ink">
            From 402 to receipt in four moves.
          </h2>
          <ol className="mt-10 grid gap-5 md:grid-cols-2">
            {[
              {
                n: "01",
                t: "Challenge",
                c: "The agent requests a resource. The merchant answers 402 Payment Required with X-Payment-* headers naming the merchant, amount in stroops, asset and request id.",
              },
              {
                n: "02",
                t: "Simulate",
                c: "createSentinelFetch simulates check_policy without submitting a transaction. Zero fees for a straight yes or no.",
              },
              {
                n: "03",
                t: "Settle",
                c: "The middleware submits guarded_spend. If every rule passes, funds move and spend_approved is emitted. Otherwise nothing moves and spend_blocked records the reason code.",
              },
              {
                n: "04",
                t: "Verify",
                c: "The client retries with X-Payment-Receipt: <tx hash>. The merchant looks the transaction up on Soroban RPC and accepts only a matching spend_approved event.",
              },
            ].map((step) => (
              <li key={step.n} className="card-soft p-6 md:p-8">
                <div className="flex items-baseline gap-5">
                  <span className="heading numeral text-signal">{step.n}</span>
                  <h3 className="heading-sm text-ink">{step.t}</h3>
                </div>
                <p className="body-copy mt-4 text-ink/65">{step.c}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Reason codes */}
        <section className="pt-24">
          <p className="eyebrow text-ink/45">04 · Reason codes</p>
          <div className="mt-4 grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <h2 className="heading-lg text-ink">Policy speaks in numbers.</h2>
              <p className="body-copy mt-6 max-w-[360px] text-ink/65">
                Every blocked attempt carries a code from{" "}
                <code className="mono text-[13px] text-ink">FIREWALL_REASON_MAP</code> in the
                contract event. Escalations above the per-tx cap follow the same record.
              </p>
              <p className="small-copy mt-6 text-ink/50">
                Contract · <span className="mono">{shortAddr(SENTINEL_CONFIG.contractId, 8)}</span>
              </p>
            </div>

            <div className="card-lift p-2">
              <ul>
                {reasonRows.map((row, i) => (
                  <li
                    key={row.code}
                    className={`flex items-center justify-between gap-4 px-5 py-3.5 ${
                      i === 0 ? "" : "border-t border-sand/70"
                    }`}
                  >
                    <span className="small-copy text-ink">{row.label}</span>
                    <span className="pill bg-linen numeral text-signal">{row.code}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Routes */}
        <section className="pt-24">
          <p className="eyebrow text-ink/45">05 · Routes</p>
          <h2 className="heading-lg mt-4 text-ink">Three endpoints. No secrets in the browser.</h2>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {routes.map((route) => (
              <div key={route.path} className="card-tint p-6">
                <span className="pill bg-white text-signal">{route.method}</span>
                <p className="mono mt-5 break-all text-[13px] text-ink">{route.path}</p>
                <p className="body-copy mt-3 text-ink/65">{route.copy}</p>
              </div>
            ))}
          </div>
        </section>

        {/* CTA */}
        <section className="pt-24">
          <div className="rounded-2xl bg-linen p-8 md:p-14">
            <p className="eyebrow text-signal">Next</p>
            <h2 className="heading-lg mt-4 max-w-[620px] text-ink">
              See the vault answer in real time.
            </h2>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link href="/dashboard" className="btn-primary">
                Open the dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/#scope" className="ghost-link">
                Read the scope notes
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
