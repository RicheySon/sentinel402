# AGENTS.md — Sentinel402 Verification & Build Guide

## Quick Verification Commands
1. **Contract Unit Tests (Rust / Soroban SDK 30.0.0):**
   `cd contracts && cargo test`
2. **Build Optimized Protocol 30 WASM:**
   `cd contracts && stellar contract build`
3. **Middleware Unit Tests:**
   `npm install && npm run test:middleware`
4. **Live Stellar Testnet Verification:**
   `npm run demo:testnet`
5. **Production Web Build:**
   `npm run build`

## Key Files
- `contracts/agent-policy/src/lib.rs` — `AgentPolicySmartAccount` Soroban contract (20 exported functions)
- `contracts/agent-policy/src/types.rs` — Policy, session, escalation, and typed error structs
- `contracts/agent-policy/src/events.rs` — `#[contractevent]` typed telemetry definitions
- `contracts/agent-policy/src/test.rs` — 7 unit/integration tests covering all firewall invariants
- `src/lib/sentinel-sdk.ts` — x402/MPP pre-sign middleware + `@stellar/stellar-sdk@17.4.0` RPC client
- `src/app/api/observatory/route.ts` — Live Testnet RPC state + `getEvents` API
- `src/app/api/sandbox/route.ts` — Interactive 3-flow Testnet Judge Sandbox API
- `src/app/api/x402-merchant/route.ts` — Live HTTP 402 Payment Required merchant endpoint
- `scripts/demo-testnet.ts` — Standalone 3-flow CLI judge testbed
- `deployment.testnet.json` — Verified Stellar Testnet contract ID, accounts, and transaction hashes
