"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Lock,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import { formatStroops, SENTINEL_CONFIG, shortAddr } from "@/lib/config";
import type {
  ObservatoryEvent,
  PolicyCheckResult,
  GuardedSpendResult,
  VaultState,
} from "@/lib/sentinel-sdk";

interface SandboxResponse {
  ok: boolean;
  flow?: string;
  summary?: string;
  error?: string;
  httpChallengeStatus?: number;
  finalApiStatus?: number;
  txHash?: string;
  ledger?: number;
  explorerUrl?: string;
  preSignCheck?: PolicyCheckResult;
  settlement?: GuardedSpendResult;
  challengeHeaders?: Record<string, string>;
}

function formatTtl(ms: number): string {
  if (ms <= 0) return "expired";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  return `${hours}h ${mins}m ${secs}s`;
}

const flows = [
  {
    key: "allowlisted_x402",
    tag: "01 · Allowed",
    title: "Allowlisted API",
    amount: "0.5 XLM",
    copy: "Passes the allowlist and the 10 XLM per-tx cap. Settles on Testnet, then unlocks HTTP 200.",
    busy: "Settling…",
    action: "Run payment",
    tint: "rgba(188, 255, 187, 0.45)",
    accent: "#34c771",
    icon: CheckCircle2,
  },
  {
    key: "rogue_merchant",
    tag: "02 · Blocked",
    title: "Unlisted merchant",
    amount: "2.0 XLM",
    copy: "The payee is not on the allowlist. Stopped on-chain as code 9 before a single stroop moves.",
    busy: "Blocking…",
    action: "Try the attack",
    tint: "rgba(251, 45, 84, 0.06)",
    accent: "#fb2d54",
    icon: ShieldAlert,
  },
  {
    key: "over_cap",
    tag: "03 · Over cap",
    title: "Cap spike",
    amount: "25.0 XLM",
    copy: "Above the 10 XLM per-transaction limit. Blocked as code 10, zero XLM moved, event recorded.",
    busy: "Enforcing cap…",
    action: "Test the cap",
    tint: "rgba(245, 255, 187, 0.75)",
    accent: "#360802",
    icon: Flame,
  },
] as const;

export default function ObservatoryDashboard() {
  const [vault, setVault] = useState<VaultState | null>(null);
  const [events, setEvents] = useState<ObservatoryEvent[]>([]);
  const [sandboxEnabled, setSandboxEnabled] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [runningFlow, setRunningFlow] = useState<string | null>(null);
  const [trace, setTrace] = useState<SandboxResponse | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const confirmDialog = useRef<HTMLDialogElement>(null);
  const [requestedAction, setRequestedAction] = useState<"freeze" | "unfreeze">("freeze");
  const reading = useRef(false);

  const loadData = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    setLoading(true);
    try {
      setErrorMsg(null);
      const res = await fetch("/api/observatory", { cache: "no-store" });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Could not load the observatory");
      setVault(data.vault);
      setEvents(data.events || []);
      setSandboxEnabled(Boolean(data.sandboxEnabled));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Soroban RPC did not answer");
    } finally {
      reading.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const poll = setInterval(loadData, 15000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [loadData]);

  const runSandboxFlow = async (flow: string) => {
    setRunningFlow(flow);
    setTrace(null);
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flow }),
      });
      const data = (await res.json()) as SandboxResponse;
      setTrace(data);
      await loadData();
    } catch (err) {
      setTrace({
        ok: false,
        flow,
        error: err instanceof Error ? err.message : "Request failed",
      });
    } finally {
      setRunningFlow(null);
    }
  };

  const session = vault?.session;
  const spent = BigInt(session?.spentInEpochStroops || "0");
  const dailyCap = BigInt(session?.dailyCapStroops || "1");
  const dailyPct = Math.min(100, Number((spent * 10000n) / dailyCap) / 100);
  const ttlRemainingMs = session ? Math.max(0, session.expiresAtMs - nowMs) : 0;
  const disabled = runningFlow !== null || !sandboxEnabled;

  return (
    <div className="min-h-screen bg-paper">
      <SiteNav />

      <main className="container-x pb-10 pt-12 md:pt-16">
        {errorMsg && (
          <div
            className="mb-8 flex items-center gap-3 rounded-2xl px-5 py-4 text-[14px]"
            style={{ background: "rgba(251, 45, 84, 0.08)", color: "#a8180a" }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span role="alert">{errorMsg}</span>
          </div>
        )}

        {/* Page masthead */}
        <section className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="pill border border-sand text-ink/60">
              <span className="h-1.5 w-1.5 rounded-full bg-signal" />
              Stellar Testnet · Protocol 30
            </div>
            <h1 className="display-lg mt-6 text-ink">
              Obser<span className="text-signal">vatory</span>
            </h1>
            <p className="subheading mt-5 max-w-[600px] text-ink/70">
              The vault, the policy and every attempt — read straight from the contract.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`${SENTINEL_CONFIG.explorerBaseUrl}/contract/${SENTINEL_CONFIG.contractId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-[84px] border border-sand px-4 py-2.5 text-[12px] tracking-[0.03em] text-ink/70 transition-colors hover:border-signal hover:text-signal"
            >
              <span className="mono">Contract {shortAddr(SENTINEL_CONFIG.contractId, 5)}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {vault && (
              <span className="inline-flex items-center gap-2 rounded-[84px] border border-sand px-4 py-2.5 text-[12px] tracking-[0.03em] text-ink/60">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald" />
                <span className="numeral">Ledger #{vault.latestLedger.toLocaleString()}</span>
              </span>
            )}
            <button
              onClick={loadData}
              disabled={loading}
              aria-busy={loading}
              className="btn-outline"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </section>

        {/* KPI cards */}
        <section className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="card-lift p-6">
            <div className="flex items-center justify-between">
              <p className="eyebrow text-ink/45">Vault balance</p>
              <ShieldCheck className="h-4 w-4 text-signal" />
            </div>
            <p className="heading numeral mt-6 text-ink">
              {vault ? formatStroops(vault.vaultBalanceStroops) : "—"}
              <span className="caption ml-2 text-ink/45">XLM</span>
            </p>
            <p className="small-copy mt-3 text-ink/50">Owner&apos;s deposited XLM (SAC)</p>
          </div>

          <div className="card-lift p-6">
            <div className="flex items-center justify-between">
              <p className="eyebrow text-ink/45">Approved spends</p>
              <CheckCircle2 className="h-4 w-4 text-emerald" />
            </div>
            <p className="heading numeral mt-6 text-ink">
              {vault ? vault.stats.totalApprovedTxs : "—"}
            </p>
            <p className="small-copy mt-3 text-ink/50">
              {vault ? `${formatStroops(vault.stats.totalVolumeSettledStroops)} XLM settled under policy` : "Loading…"}
            </p>
          </div>

          <div className="rounded-2xl bg-linen p-6">
            <div className="flex items-center justify-between">
              <p className="eyebrow text-signal">Threats blocked</p>
              <ShieldAlert className="h-4 w-4 text-signal" />
            </div>
            <div className="mt-6 flex items-baseline gap-3">
              <p className="heading numeral text-ink">{vault ? vault.stats.totalBlockedTxs : "—"}</p>
              <span className="pill bg-white text-signal">0 XLM lost</span>
            </div>
            <p className="small-copy mt-3 text-ink/55">Rogue payees, cap spikes, frozen attempts</p>
          </div>

          <div className="card-lift p-6">
            <div className="flex items-center justify-between">
              <p className="eyebrow text-ink/45">Agent session</p>
              <Clock className="h-4 w-4 text-cobalt" />
            </div>
            <div className="mt-6">
              {!session ? <span className="pill bg-linen text-ink/70" role="status">{loading ? "Loading session…" : "Session unavailable"}</span> : ttlRemainingMs === 0 ? <span className="pill bg-linen text-ink">Expired</span> : session.frozen ? (
                <span className="pill bg-[rgba(251,45,84,0.1)] text-coral">
                  <Lock className="h-3.5 w-3.5" /> Frozen
                </span>
              ) : (
                <span className="pill bg-[rgba(52,199,113,0.14)] text-[#157a41]">
                  <Unlock className="h-3.5 w-3.5" /> Active
                </span>
              )}
            </div>
            <p className="small-copy mt-3 text-ink/50">
              {session ? `${session.label} · expires in ${formatTtl(ttlRemainingMs)}` : "No session loaded"}
            </p>
          </div>
        </section>

        {/* Live sandbox */}
        <section className="mt-14">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="eyebrow text-ink/45">Interactive</p>
              <h2 className="heading mt-3 text-ink">Live sandbox.</h2>
              <p className="body-copy mt-3 max-w-[560px] text-ink/60">
                Every press sends a real transaction to the deployed Soroban contract and leaves a
                verifiable event. No wallet needed.
              </p>
            </div>
            {!sandboxEnabled && !loading && !errorMsg && (
              <span className="pill self-start border border-sand text-ink/60 md:self-auto">
                Read-only — add Testnet signer keys to run writes
              </span>
            )}
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
            {flows.map((flow) => (
              <button
                key={flow.key}
                aria-busy={runningFlow === flow.key}
                disabled={disabled}
                onClick={() => runSandboxFlow(flow.key)}
                className="action-tile group flex flex-col justify-between rounded-2xl p-6 text-left transition-transform duration-300 hover:-translate-y-1 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
                style={{ background: flow.tint }}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="pill bg-white text-ink/70">{flow.tag}</span>
                    <flow.icon className="h-5 w-5" style={{ color: flow.accent }} />
                  </div>
                  <h3 className="heading-sm mt-7 text-ink">{flow.title}</h3>
                  <p className="caption numeral mt-2" style={{ color: flow.accent }}>
                    {flow.amount}
                  </p>
                  <p className="body-copy mt-3 text-ink/65">{flow.copy}</p>
                </div>
                <span
                  className="small-copy mt-6 inline-flex items-center gap-2 font-medium"
                  style={{ color: flow.accent === "#360802" ? "#f73b20" : flow.accent }}
                >
                  {runningFlow === flow.key ? flow.busy : flow.action}
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </span>
              </button>
            ))}

            <button
              disabled={disabled || !session}
              aria-haspopup="dialog"
              onClick={() => {
                setRequestedAction(session?.frozen ? "unfreeze" : "freeze");
                confirmDialog.current?.showModal();
              }}
              className="action-tile group flex flex-col justify-between rounded-2xl bg-[rgba(71,126,233,0.08)] p-6 text-left transition-transform duration-300 hover:-translate-y-1 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="pill bg-white text-ink/70">04 · Kill-switch</span>
                  {session?.frozen ? (
                    <Unlock className="h-5 w-5 text-cobalt" />
                  ) : (
                    <Power className="h-5 w-5 text-cobalt" />
                  )}
                </div>
                <h3 className="heading-sm mt-7 text-ink">
                  {session?.frozen ? "Restore session" : "Freeze the agent"}
                </h3>
                <p className="caption mt-2 text-cobalt">
                  Owner signature
                </p>
                <p className="body-copy mt-3 text-ink/65">
                  {session?.frozen
                    ? "Bring the session back online on-chain so approved payments can resume."
                    : "Freeze spending authority instantly. Every spend fails with code 7 until you restore it."}
                </p>
              </div>
              <span className="small-copy mt-6 inline-flex items-center gap-2 font-medium text-cobalt">
                {runningFlow === "freeze" || runningFlow === "unfreeze"
                  ? "Updating…"
                  : session?.frozen
                  ? "Restore agent"
                  : "Trigger freeze"}
                <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </button>
          </div>

          <dialog ref={confirmDialog} className="vault-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-detail">
            <span className="dialog-symbol">{requestedAction === "freeze" ? <Lock size={22}/> : <Unlock size={22}/>}</span>
            <h3 id="confirm-title" className="heading-sm mt-5">{requestedAction === "freeze" ? "Freeze agent spending?" : "Restore agent spending?"}</h3>
            <p id="confirm-detail" className="body-copy mt-3">{requestedAction === "freeze"
              ? "Once confirmed on Stellar Testnet, the vault will block this agent’s payments until spending is restored."
              : "The agent will be able to make Testnet payments within its existing policy limits."}</p>
            <div className="mt-7 flex flex-wrap justify-end gap-2">
              <button type="button" autoFocus className="btn-outline" onClick={() => confirmDialog.current?.close()}>Cancel</button>
              <button type="button" className="btn-primary" disabled={disabled || !session || session.frozen !== (requestedAction === "unfreeze")} onClick={() => {
                confirmDialog.current?.close();
                void runSandboxFlow(requestedAction);
              }}>{requestedAction === "freeze" ? "Freeze spending" : "Restore spending"}</button>
            </div>
          </dialog>
          {/* Live trace */}
          <div role="status" aria-live="polite">
            {runningFlow && !trace && <p className="tx-state"><RefreshCw size={18} className="animate-spin" />Waiting for the Testnet result…</p>}
            {trace && <p className="tx-state" data-state={!trace.ok ? "error" : trace.settlement?.outcome === "BLOCKED" ? "blocked" : "confirmed"}>
              {!trace.ok ? <AlertTriangle size={18}/> : trace.settlement?.outcome === "BLOCKED" ? <ShieldAlert size={18}/> : <CheckCircle2 size={18}/>}
              {!trace.ok ? "Request failed" : trace.settlement?.outcome === "BLOCKED" ? "Payment blocked by policy" : "Transaction confirmed"}
            </p>}
          </div>
          {trace && (
            <div className="mt-6 rounded-2xl bg-linen p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-signal" />
                  <span className="eyebrow text-ink/60">Live trace · {trace.flow}</span>
                </div>
                {(trace.settlement?.explorerUrl || trace.explorerUrl) && (
                  <a
                    href={trace.settlement?.explorerUrl || trace.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ghost-link"
                  >
                    Verify on Stellar Expert
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              {trace.error ? (
                <p className="body-copy mt-4 text-coral">Error: {trace.error}</p>
              ) : (
                <div className="mt-4 space-y-2">
                  <p className="subheading text-ink">{trace.summary}</p>
                  <div className="space-y-1.5 font-mono text-[12px] leading-relaxed text-ink/60">
                    {trace.preSignCheck && (
                      <p>
                        pre-sign · allowed={String(trace.preSignCheck.allowed)} · reason=
                        {trace.preSignCheck.reasonCodeName} · escalation=
                        {String(trace.preSignCheck.requiresEscalation)}
                      </p>
                    )}
                    {trace.settlement && (
                      <p>
                        on-chain ·{" "}
                        <span
                          className={
                            trace.settlement.outcome === "APPROVED"
                              ? "text-[#157a41]"
                              : "text-coral"
                          }
                        >
                          {trace.settlement.outcome}
                        </span>{" "}
                        · ledger #{trace.settlement.ledger} · tx {trace.settlement.txHash}
                      </p>
                    )}
                    {trace.txHash && !trace.settlement && <p>tx {trace.txHash}</p>}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Policy + events */}
        <section className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="card-tint p-6 lg:col-span-4">
            <p className="eyebrow text-ink/45">Policy</p>
            <h2 className="heading-sm mt-3 text-ink">Agent session</h2>

            <div className="mt-6 space-y-3">
              <div className="field-tint p-4">
                <p className="caption text-ink/50">Agent key · signs require_auth</p>
                <p className="mono mt-2 break-all text-[12px] text-ink">
                  {session?.agent || SENTINEL_CONFIG.agentPublicKey}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="field-tint p-4">
                  <p className="caption text-ink/50">Per-tx cap</p>
                  <p className="heading-sm numeral mt-2 text-ink">
                    {session ? formatStroops(session.perTxCapStroops) : "—"}
                    <span className="caption ml-1 text-ink/45">XLM</span>
                  </p>
                </div>
                <div className="field-tint p-4">
                  <p className="caption text-ink/50">24h budget</p>
                  <p className="heading-sm numeral mt-2 text-ink">
                    {session ? formatStroops(session.dailyCapStroops) : "—"}
                    <span className="caption ml-1 text-ink/45">XLM</span>
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="caption text-ink/55">Budget used</p>
                  <p className="caption numeral text-ink">
                    {session ? formatStroops(session.spentInEpochStroops) : "0"} /{" "}
                    {session ? formatStroops(session.dailyCapStroops) : "100"} XLM
                  </p>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-linen">
                  <div
                    className="h-full rounded-full bg-signal transition-all"
                    style={{ width: `${Math.max(2, dailyPct)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-white p-4">
                <p className="caption text-ink/55">Merchant allowlist</p>
                <ul className="mt-3 space-y-2">
                  {(session?.allowlist || [SENTINEL_CONFIG.allowlistedMerchant]).map((m) => (
                    <li key={m} className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald" />
                      <span className="mono break-all text-[12px] text-ink/75">
                        {shortAddr(m, 8)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          <div className="card-lift p-6 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-signal" />
                <h2 className="heading-sm text-ink">On-chain events</h2>
              </div>
              <span className="caption numeral text-ink/45">
                {events.length} events in window
              </span>
            </div>

            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead>
                  <tr className="border-b border-sand">
                    <th className="caption pb-3 font-medium text-ink/45">Event</th>
                    <th className="caption pb-3 font-medium text-ink/45">Detail</th>
                    <th className="caption pb-3 font-medium text-ink/45">Amount</th>
                    <th className="caption pb-3 font-medium text-ink/45">Ledger</th>
                    <th className="caption pb-3 text-right font-medium text-ink/45">Proof</th>
                  </tr>
                </thead>
                <tbody>
                  {events.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="small-copy py-12 text-center text-ink/40">
                        {loading
                          ? <span role="status" className="ledger-loading">Reading Stellar Testnet…</span>
                          : errorMsg ? "Event history unavailable. Refresh to try again."
                          : "No contract events in the recent ledger window."}
                      </td>
                    </tr>
                  ) : (
                    events.slice(0, 15).map((ev) => {
                      const isBlocked = ev.type.includes("blocked");
                      const isApproved = ev.type.includes("approved");
                      const isFrozen = ev.type.includes("frozen");
                      const tagClass = isApproved
                        ? "bg-[rgba(52,199,113,0.14)] text-[#157a41]"
                        : isBlocked
                        ? "bg-[rgba(251,45,84,0.1)] text-coral"
                        : isFrozen
                        ? "bg-[rgba(71,126,233,0.1)] text-cobalt"
                        : "bg-linen text-ink/65";
                      return (
                        <tr key={ev.id} className="border-b border-sand/60 last:border-0">
                          <td className="py-3.5 pr-3">
                            <span className={`pill mono ${tagClass}`}>{ev.type}</span>
                          </td>
                          <td className="py-3.5 pr-3 text-[13px] text-ink/75">
                            {ev.reasonLabel ? (
                              <span className="text-coral">{ev.reasonLabel}</span>
                            ) : ev.protocol ? (
                              <span className="mono uppercase text-ink">
                                {ev.protocol} → {shortAddr(ev.merchant || "", 4)}
                              </span>
                            ) : (
                              <span className="text-ink/55">
                                {ev.label ? `Session “${ev.label}”` : "Policy state update"}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 pr-3 text-[13px] tabular-nums text-ink">
                            {ev.amountStroops ? `${formatStroops(ev.amountStroops)} XLM` : "—"}
                          </td>
                          <td className="py-3.5 pr-3 text-[13px] tabular-nums text-ink/55">
                            #{ev.ledger}
                          </td>
                          <td className="py-3.5 text-right">
                            <a
                              href={ev.explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mono inline-flex items-center gap-1 text-[12px] text-signal hover:opacity-70"
                            >
                              {ev.txHash.slice(0, 8)}…
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Scope notes */}
        <section className="mt-14">
          <p className="eyebrow text-ink/45">The fine print</p>
          <h2 className="heading mt-3 text-ink">Read before you trust.</h2>
          <ul className="mt-8 grid gap-x-10 gap-y-5 md:grid-cols-2">
            <li className="border-t border-sand pt-4 small-copy text-ink/65">
              The agent key is an ordinary Stellar account. The vault checks{" "}
              <code className="mono text-ink">agent.require_auth()</code> and applies the policy.
              Not a custom smart account, no Protocol 27 delegated signers.
            </li>
            <li className="border-t border-sand pt-4 small-copy text-ink/65">
              Session expiry and the 24h window are stored in milliseconds; ledger time is in
              whole seconds, so enforcement lands on the ledger close.
            </li>
            <li className="border-t border-sand pt-4 small-copy text-ink/65">
              Sandbox buttons sign with Testnet-only demo keys held by this server. Anyone can
              press them; they only move Testnet XLM inside this demo vault.
            </li>
            <li className="border-t border-sand pt-4 small-copy text-ink/65">
              The dashboard polls Soroban RPC every 15 seconds. It is not a push stream.
            </li>
            <li className="border-t border-sand pt-4 small-copy text-ink/65">
              Payments follow the HTTP 402 pattern with custom{" "}
              <code className="mono text-ink">X-Payment-*</code> headers. No MPP library or
              payment channel is integrated.
            </li>
            <li className="border-t border-sand pt-4 small-copy text-ink/65">
              The demo merchant verifies receipts on-chain but keeps no used-receipt log. A valid
              receipt can be presented again.
            </li>
          </ul>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
