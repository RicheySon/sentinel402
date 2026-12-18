# Sentinel402 — On-Chain Spend Firewall for x402 & MPP AI Agents on Stellar

> **Built for Stellar Hacks: Full Orbit (Dec 14–29, 2026) on Stellar Protocol 30 ("Bell")**
> Non-custodial Soroban policy smart-account vault, delegated agent session keys, millisecond TTLs, instant kill-switch, x402/MPP pre-sign firewall middleware, and real-time `getEvents` Spend Observatory.

---

## Why Sentinel402?

Autonomous AI agents paying for APIs, data feeds, and compute over **HTTP 402 (x402)** and **MPP** cannot safely hold unconstrained treasury keys. A single prompt injection, runaway loop, or malicious merchant endpoint can drain an agent wallet in seconds.

**Sentinel402** is **not** a basic x402 paywall or agent registry—it is a **non-custodial on-chain spend firewall** on Stellar Soroban:
- **Delegated Agent Session Keys (Protocol 27 Zipper-style Policy Auth):** Treasury owners fund a Soroban SAC vault and delegate scoped session keys to AI agents with hard on-chain constraints—agents never touch the owner's master key.
- **Deterministic On-Chain Policy Guardrails:** Enforces per-transaction spend caps, rolling 24-hour (`86,400,000 ms`) epoch budgets, dynamic merchant allowlists, replay protection (`BytesN<32>` request IDs), millisecond session TTLs, and high-value human escalations (`60,000 ms` expiry).
- **Instant Owner Kill-Switch & Global Circuit-Breaker:** One-click `freeze_agent` / `set_global_freeze` immediately halts agent spending on-chain.
- **Verifiable On-Chain Threat Telemetry (`#[contractevent]` + `getEvents`):** `guarded_spend` atomically transfers tokens *only* when every rule passes (`SpendApproved`); on any policy violation, it transfers **0 tokens**, increments `blocked_count`, and emits a structured `SpendBlocked` event with exact reason code for real-time observatory monitoring.
- **Drop-In x402 / MPP Pre-Sign Middleware (`@stellar/stellar-sdk@17.4.0`):** Intercepts HTTP `402 Payment Required` challenges, screens against on-chain policy via zero-fee `simulateTransaction`, settles approved payments on Stellar Testnet, and retries with `X-Payment-Receipt`.

---

## Architecture

```text
AI Agent (Delegated Session Key)
   │  1. GET /api/x402-merchant
   ▼
x402 / MPP Merchant API ──▶ Returns HTTP 402 + X-Payment-* Challenge Headers
   │
   ▼  2. Sentinel402 Pre-Sign Middleware (src/lib/sentinel-sdk.ts)
   │     • simulateTransaction("check_policy") — zero-fee policy screen
   │     • submit guarded_spend() to Stellar Testnet
   ▼
AgentPolicySmartAccount (Soroban Protocol 30 Contract)
   ├── Per-Tx Cap & Rolling 24h Daily Cap (86,400,000 ms)
   ├── On-Chain Merchant Allowlist
   ├── Millisecond Session TTL & Escalation Expiry
   ├── Instant Kill-Switch (freeze_agent / set_global_freeze)
   └── Emits #[contractevent]: SpendApproved | SpendBlocked | AgentFrozen
         │
         ▼  3. Live Soroban RPC getEvents Stream
Next.js Spend Observatory & Interactive Judge Sandbox
```

---

## Live Spend Observatory ## Verified Stellar Testnet Deployment Interactive Judge Sandbox

- **Live App (Vercel):** https://sentinel402.vercel.app
- **GitHub Repository:** https://github.com/RicheySon/sentinel402

## Verified Stellar Testnet Deployment (Protocol 30 "Bell")

- **Network:** Stellar Testnet (`Test SDF Network ; September 2015`)
- **Contract ID:** [`CCRQ3OWTH5KTVMXTP55O6SAU6CXNSJBUCAHFCRPOZYIMRXKGQXSTCFQR`](https://stellar.expert/explorer/testnet/contract/CCRQ3OWTH5KTVMXTP55O6SAU6CXNSJBUCAHFCRPOZYIMRXKGQXSTCFQR)
- **WASM Hash:** `4e4b450a23fb90776cbdc70f704e622e260ad0e64f4db910eea64c4c61cbd376` (24 KB optimized `wasm32v1-none`)
- **Vault Token SAC (Native XLM):** `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- **Toolchain:** `stellar-cli 30.0.1` · `soroban-sdk 30.0.0` · `@stellar/stellar-sdk 17.4.0` · Node 22+

### Verified Live Testnet Transactions

| Flow / Action | On-Chain Outcome | Stellar Expert Proof |
|---|---|---|
| Contract Deploy | Deployed `AgentPolicySmartAccount` | [`c8f95846...`](https://stellar.expert/explorer/testnet/tx/c8f958468dbf95bc6ae4cd8d76270796fbbd90cfc6116a58a3323eaf1c1ca67) |
| Initialize Vault | Owner + XLM SAC bound | [`322e7616...`](https://stellar.expert/explorer/testnet/tx/322e7616b99cc616c7cf7fb41762ba369af2c99a642d1bc621cb9b08db990450) |
| Deposit 500 XLM | Vault funded via SAC transfer | [`0ddc6fd0...`](https://stellar.expert/explorer/testnet/tx/0ddc6fd032e67c5c0cff34edd7a80c5fb0051381213818a7318769482e045a9f) |
| Create Agent Session | 10 XLM/tx, 100 XLM/24h, allowlist, ms-TTL | [`1f56f6f5...`](https://stellar.expert/explorer/testnet/tx/1f56f6f51c0d864c61c404ab214f19d36e6c28d717005e837e9d010107448ecb) |
| **Flow 1: Allowed x402 Spend** | `SpendApproved` (0.5 XLM) → HTTP 200 | [`48779e59...`](https://stellar.expert/explorer/testnet/tx/48779e5951db54dca259e533fc1f9a4e3625bd28a12fa38bac573c123a6f5312) |
| **Flow 2A: Rogue MPP Merchant** | `SpendBlocked` (Code 9, 0 XLM moved) | [`63778822...`](https://stellar.expert/explorer/testnet/tx/6377882260860c08597882b77166d0cdd4d938677788c545ef23d2f34fa7757e) |
| **Flow 2B: Over-Cap Spike (25 XLM)** | `SpendBlocked` (Code 10, 0 XLM moved) | [`2665d12e...`](https://stellar.expert/explorer/testnet/tx/2665d12eb2c1d9cf843aef681859f0dc4b908837573766f60f6e328e203d1f3d) |
| **Flow 3: Kill-Switch Freeze** | `AgentFrozen` emitted on-chain | [`5db86665...`](https://stellar.expert/explorer/testnet/tx/5db86665b2cc9d1dd09ba82b740777dbb9cd1c6091b243f47b9cd0c8680d70d4) |
| **Flow 3: Blocked While Frozen** | `SpendBlocked` (Code 7, 0 XLM moved) | [`843b405f...`](https://stellar.expert/explorer/testnet/tx/843b405f21a6cfa9e1f698fc809ba562dd11980294f9e7dbea423f0681e4ded5) |
| **Flow 3: Owner Unfreeze** | `AgentUnfrozen` restored | [`1bf2839f...`](https://stellar.expert/explorer/testnet/tx/1bf2839f1b525efd48b227757b2bb0508487606400713071bf5e029ed11c8cc2) |

---

## How to Run (One-Command Judge Verification)

### 1. Run Soroban Smart Contract Tests (7 tests)
```bash
npm run test:contracts
```

### 2. Install Dependencies & Run Middleware Unit Tests
```bash
npm install
npm run test:middleware
```

### 3. Verify Live Stellar Testnet State & Events (Zero Config)
```bash
npm run demo:testnet
```
*(Queries the live deployed Testnet contract and prints verified on-chain `SpendApproved`, `SpendBlocked`, and `AgentFrozen` events. If `.env.local` includes Testnet owner/agent secret keys, it also spins up a local HTTP 402 server and executes all 3 live write flows end-to-end.)*

### 4. Launch the Spend Observatory & Interactive Judge Sandbox
```bash
npm run dev
# Open http://localhost:3000
```

---

## Honest Scope & Disclosure

- Deployed on **Stellar Testnet** using the native XLM Stellar Asset Contract (`CDLZFC3S...`) so any judge can inspect balances and events immediately via Friendbot and Stellar Expert. The contract is asset-agnostic and accepts any SAC token address (e.g., USDC SAC) at `initialize`.
- In `soroban-sdk 30.0.0`, `env.ledger().timestamp()` returns ledger close time in seconds; Sentinel402 normalizes all session TTLs, rolling 24h windows, and escalation expiries into millisecond units (`u64`, `timestamp * 1000`) for direct parity with x402/MPP client millisecond timestamps and Protocol 30 RPC close-time telemetry.
- All code in this repository was written fresh during the **Dec 14–29, 2026** Stellar Hacks: Full Orbit window.

---

## Contributors

- **Godrich Armah (Royale Alaka)** — [@RicheySon](https://github.com/RicheySon)
- **dcablorh** — [@dcablorh](https://github.com/dcablorh)
- **Richmond Andoh** — [@Richmond-Andoh](https://github.com/Richmond-Andoh)
