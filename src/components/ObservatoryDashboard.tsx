"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Unlock,
  Zap,
} from "lucide-react";
import { formatStroops, SENTINEL_CONFIG, shortAddr } from "@/lib/config";
import type { ObservatoryEvent, PolicyCheckResult, GuardedSpendResult, VaultState } from "@/lib/sentinel-sdk";

interface SandboxResponse {
  ok: boolean;
  flow?: string;
  summary?: string;
  error?: string;
  httpChallengeStatus?: number;
  finalApiStatus?: number;
  txHash?: string;
  explorerUrl?: string;
  preSignCheck?: PolicyCheckResult;
  settlement?: GuardedSpendResult;
  challengeHeaders?: Record<string, string>;
}

function formatTtl(ms: number): string {
  if (ms <= 0) return "EXPIRED";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  return `${hours}h ${mins}m ${secs}s`;
}

export default function ObservatoryDashboard() {
  const [vault, setVault] = useState<VaultState | null>(null);
  const [events, setEvents] = useState<ObservatoryEvent[]>([]);
  const [sandboxEnabled, setSandboxEnabled] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [runningFlow, setRunningFlow] = useState<string | null>(null);
  const [trace, setTrace] = useState<SandboxResponse | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setErrorMsg(null);
      const res = await fetch("/api/observatory", { cache: "no-store" });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Failed to load observatory");
      setVault(data.vault);
      setEvents(data.events || []);
      setSandboxEnabled(Boolean(data.sandboxEnabled));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "RPC fetch failed");
    } finally {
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

  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#07090f]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight text-white">Sentinel402</h1>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  Protocol 30 &ldquo;Bell&rdquo; · Testnet
                </span>
              </div>
              <p className="text-xs text-slate-400">
                On-chain spending policy vault for AI agents paying HTTP 402 (x402) APIs
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`${SENTINEL_CONFIG.explorerBaseUrl}/contract/${SENTINEL_CONFIG.contractId}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 font-mono text-xs text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
            >
              <span>Contract: {shortAddr(SENTINEL_CONFIG.contractId, 6)}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {vault && (
              <span className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-1.5 font-mono text-xs text-slate-400">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                Ledger #{vault.latestLedger.toLocaleString()}
              </span>
            )}
            <button
              onClick={loadData}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh RPC
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        {errorMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* KPI Grid */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-800/80 bg-[#0d111a] p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-400">
              <span>Vault Treasury Balance</span>
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
              {vault ? `${formatStroops(vault.vaultBalanceStroops)} XLM` : "—"}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Holds the owner's deposited XLM (SAC)
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-[#0d111a] p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-400">
              <span>Approved Agent Spends</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">
                {vault ? vault.stats.totalApprovedTxs : "—"}
              </span>
              <span className="font-mono text-xs text-slate-400">
                ({vault ? formatStroops(vault.stats.totalVolumeSettledStroops) : "0"} XLM)
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Settled atomically under policy caps
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-[#0d111a] p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-400">
              <span>Threats Blocked On-Chain</span>
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-rose-400 tabular-nums">
                {vault ? vault.stats.totalBlockedTxs : "—"}
              </span>
              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] text-rose-300">
                0 XLM lost
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Rogue payees, cap spikes &amp; frozen attempts
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-[#0d111a] p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-400">
              <span>Agent Session Status</span>
              <Clock className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 flex items-center gap-2">
              {session?.frozen ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300">
                  <Lock className="h-3.5 w-3.5" /> FROZEN (KILL-SWITCH)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                  <Unlock className="h-3.5 w-3.5" /> ACTIVE · {session?.label || "x402bot"}
                </span>
              )}
            </div>
            <p className="mt-2 font-mono text-xs text-slate-400">
              ms-TTL: <span className="text-sky-300">{session ? formatTtl(ttlRemainingMs) : "—"}</span>
            </p>
          </div>
        </section>

        {/* Interactive 3-Flow Judge Sandbox */}
        <section className="rounded-2xl border border-slate-800/80 bg-[#0d111a] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Zap className="h-5 w-5 text-amber-400" />
                <h2 className="text-base font-semibold text-white">
                  Interactive Judge Sandbox — Live Stellar Testnet Flows
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Submit real agent payment attempts to the deployed Soroban contract on
                Stellar Testnet. Every click submits a real Testnet transaction and emits verifiable
                Soroban events.
              </p>
            </div>
            {!sandboxEnabled && (
              <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs text-amber-300">
                Read-only mode (configure Testnet signer env vars to trigger writes)
              </span>
            )}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <button
              disabled={runningFlow !== null || !sandboxEnabled}
              onClick={() => runSandboxFlow("allowlisted_x402")}
              className="group flex flex-col justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-left transition hover:border-emerald-400/60 hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                    FLOW 1 · ALLOWED
                  </span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-white">
                  Allowlisted x402 API (0.5 XLM)
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Passes allowlist &amp; 10 XLM per-tx cap → settles on Testnet → unlocks HTTP 200.
                </p>
              </div>
              <div className="mt-3 font-mono text-xs text-emerald-300">
                {runningFlow === "allowlisted_x402" ? "Settling on Testnet..." : "Run Flow 1 →"}
              </div>
            </button>

            <button
              disabled={runningFlow !== null || !sandboxEnabled}
              onClick={() => runSandboxFlow("rogue_merchant")}
              className="group flex flex-col justify-between rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-left transition hover:border-rose-400/60 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-300">
                    FLOW 2A · BLOCKED
                  </span>
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-white">
                  Unallowlisted Merchant (2.0 XLM)
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Unallowlisted payee → blocked on-chain (Code 9), 0 XLM moved, SpendBlocked logged.
                </p>
              </div>
              <div className="mt-3 font-mono text-xs text-rose-300">
                {runningFlow === "rogue_merchant" ? "Blocking on Testnet..." : "Simulate Attack →"}
              </div>
            </button>

            <button
              disabled={runningFlow !== null || !sandboxEnabled}
              onClick={() => runSandboxFlow("over_cap")}
              className="group flex flex-col justify-between rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-left transition hover:border-amber-400/60 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                    FLOW 2B · OVER-CAP
                  </span>
                  <Flame className="h-4 w-4 text-amber-400" />
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-white">
                  Over-Cap Spike (25.0 XLM)
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Exceeds the 10 XLM per-tx limit → blocked (Code 10), 0 XLM moved.
                </p>
              </div>
              <div className="mt-3 font-mono text-xs text-amber-300">
                {runningFlow === "over_cap" ? "Enforcing Cap..." : "Test Per-Tx Cap →"}
              </div>
            </button>

            <button
              disabled={runningFlow !== null || !sandboxEnabled}
              onClick={() => runSandboxFlow(session?.frozen ? "unfreeze" : "freeze")}
              className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                session?.frozen
                  ? "border-sky-500/40 bg-sky-500/10 hover:border-sky-400"
                  : "border-purple-500/30 bg-purple-500/5 hover:border-purple-400/60 hover:bg-purple-500/10"
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded bg-purple-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-purple-300">
                    FLOW 3 · KILL-SWITCH
                  </span>
                  {session?.frozen ? (
                    <Unlock className="h-4 w-4 text-sky-400" />
                  ) : (
                    <Lock className="h-4 w-4 text-purple-400" />
                  )}
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-white">
                  {session?.frozen ? "Unfreeze Agent Session" : "Instant Owner Kill-Switch"}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  {session?.frozen
                    ? "Restore agent spending for this session on-chain."
                    : "Immediately freeze agent spend authority on-chain; all spends fail with Code 7."}
                </p>
              </div>
              <div className="mt-3 font-mono text-xs text-purple-300">
                {runningFlow === "freeze" || runningFlow === "unfreeze"
                  ? "Updating Kill-Switch..."
                  : session?.frozen
                  ? "Restore Agent →"
                  : "Trigger Freeze →"}
              </div>
            </button>
          </div>

          {/* Live Execution Trace Console */}
          {trace && (
            <div className="mt-5 rounded-xl border border-slate-800 bg-[#070a12] p-4 font-mono text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-2 text-slate-200">
                  <Terminal className="h-4 w-4 text-emerald-400" />
                  <span className="font-semibold">Live Execution Trace ({trace.flow})</span>
                </div>
                {(trace.settlement?.explorerUrl || trace.explorerUrl) && (
                  <a
                    href={trace.settlement?.explorerUrl || trace.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/25"
                  >
                    Verify on Stellar Expert <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              {trace.error ? (
                <p className="mt-3 text-rose-400">Error: {trace.error}</p>
              ) : (
                <div className="mt-3 space-y-1.5 text-slate-300">
                  <p className="text-white">{trace.summary}</p>
                  {trace.preSignCheck && (
                    <p className="text-slate-400">
                      Pre-Sign Simulation: allowed={String(trace.preSignCheck.allowed)} · reason=
                      {trace.preSignCheck.reasonCodeName} · requiresEscalation=
                      {String(trace.preSignCheck.requiresEscalation)}
                    </p>
                  )}
                  {trace.settlement && (
                    <p className="text-slate-400">
                      On-Chain Outcome:{" "}
                      <span
                        className={
                          trace.settlement.outcome === "APPROVED"
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }
                      >
                        {trace.settlement.outcome}
                      </span>{" "}
                      · Ledger #{trace.settlement.ledger} · Tx:{" "}
                      <span className="text-sky-300">{trace.settlement.txHash}</span>
                    </p>
                  )}
                  {trace.txHash && !trace.settlement && (
                    <p className="text-slate-400">
                      Tx Hash: <span className="text-sky-300">{trace.txHash}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Policy Inspector + Live getEvents Feed */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Policy Inspector */}
          <div className="space-y-4 rounded-2xl border border-slate-800/80 bg-[#0d111a] p-6 lg:col-span-4">
            <h2 className="text-base font-semibold text-white">Agent Session Policy</h2>
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                <div className="text-slate-400">Agent Key (signs agent.require_auth)</div>
                <div className="mt-1 break-all font-mono text-slate-200">
                  {session?.agent || SENTINEL_CONFIG.agentPublicKey}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-slate-400">Per-Tx Cap</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-white">
                    {session ? `${formatStroops(session.perTxCapStroops)} XLM` : "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-slate-400">Rolling 24h Cap</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-white">
                    {session ? `${formatStroops(session.dailyCapStroops)} XLM` : "—"}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                <div className="flex justify-between text-slate-400">
                  <span>24h Budget Utilization</span>
                  <span className="font-mono text-slate-200">
                    {session ? formatStroops(session.spentInEpochStroops) : "0"} /{" "}
                    {session ? formatStroops(session.dailyCapStroops) : "100"} XLM
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.max(2, dailyPct)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                <div className="text-slate-400">On-Chain Merchant Allowlist</div>
                <ul className="mt-2 space-y-1.5 font-mono text-[11px] text-emerald-300">
                  {(session?.allowlist || [SENTINEL_CONFIG.allowlistedMerchant]).map((m) => (
                    <li key={m} className="flex items-center gap-1.5 break-all">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span>{shortAddr(m, 10)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Live Soroban getEvents Feed */}
          <div className="rounded-2xl border border-slate-800/80 bg-[#0d111a] p-6 lg:col-span-8">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-sky-400" />
                <h2 className="text-base font-semibold text-white">
                  Live Soroban <code className="text-sky-300">getEvents</code> Spend Observatory
                </h2>
              </div>
              <span className="font-mono text-xs text-slate-400">
                {events.length} on-chain events
              </span>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-2.5 font-medium">Event</th>
                    <th className="pb-2.5 font-medium">Protocol / Detail</th>
                    <th className="pb-2.5 font-medium">Amount</th>
                    <th className="pb-2.5 font-medium">Ledger</th>
                    <th className="pb-2.5 text-right font-medium">Tx Proof</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {events.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        {loading ? "Querying Stellar Testnet RPC..." : "No contract events in recent ledger window."}
                      </td>
                    </tr>
                  ) : (
                    events.slice(0, 15).map((ev) => {
                      const isBlocked = ev.type.includes("blocked");
                      const isApproved = ev.type.includes("approved");
                      const isFrozen = ev.type.includes("frozen");
                      return (
                        <tr key={ev.id} className="hover:bg-slate-800/30">
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                                isApproved
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : isBlocked
                                  ? "bg-rose-500/15 text-rose-300"
                                  : isFrozen
                                  ? "bg-purple-500/15 text-purple-300"
                                  : "bg-sky-500/15 text-sky-300"
                              }`}
                            >
                              {ev.type}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-slate-300">
                            {ev.reasonLabel ? (
                              <span className="text-rose-300">{ev.reasonLabel}</span>
                            ) : ev.protocol ? (
                              <span className="font-mono uppercase text-emerald-300">
                                {ev.protocol} → {shortAddr(ev.merchant || "", 4)}
                              </span>
                            ) : (
                              <span className="text-slate-400">
                                {ev.label ? `Session "${ev.label}"` : "Policy state update"}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-slate-200 tabular-nums">
                            {ev.amountStroops ? `${formatStroops(ev.amountStroops)} XLM` : "—"}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-slate-400 tabular-nums">
                            #{ev.ledger}
                          </td>
                          <td className="py-2.5 text-right">
                            <a
                              href={ev.explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-sky-400 hover:text-sky-300"
                            >
                              {ev.txHash.slice(0, 8)}...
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
        <section className="rounded-2xl border border-slate-800/80 bg-[#0d111a] p-5 text-xs text-slate-400">
          <h2 className="text-sm font-semibold text-slate-200">Scope and trust notes</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>The agent key is an ordinary Stellar account. The vault contract checks <code>agent.require_auth()</code> and then applies the stored policy. This is not a custom smart account and does not use Protocol 27 delegated signers.</li>
            <li>Session expiry and the 24h budget window are stored in milliseconds, but ledger time is in whole seconds, so enforcement is accurate to the ledger close.</li>
            <li>Sandbox buttons sign with Testnet-only demo keys held by this server, so no wallet is needed. Anyone can press them; they only move Testnet XLM inside this demo vault.</li>
            <li>The dashboard polls the Soroban RPC every 15 seconds; it is not a push stream.</li>
            <li>Payments follow the x402 HTTP 402 pattern with custom <code>X-Payment-*</code> headers. No MPP library or payment channel is integrated.</li>
          </ul>
        </section>
      </main>
    </div>
  );
}
