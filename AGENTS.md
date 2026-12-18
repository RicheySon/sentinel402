# AGENTS.md

## Verify

```bash
npm install
npm run test:contracts      # cargo test in contracts/ (needs Rust + wasm32v1-none)
npm run test:middleware
npm run demo:testnet        # no keys needed; deploys a fresh Testnet vault with Friendbot accounts
npm run build
```

## Layout

- `contracts/agent-policy/src/lib.rs`: vault contract, policy checks, escalation, freeze
- `contracts/agent-policy/src/types.rs`: storage types, error codes, limits
- `contracts/agent-policy/src/events.rs`: contract events
- `contracts/agent-policy/src/test.rs`: 14 tests
- `contracts/wasm/sentinel402_agent_policy.wasm`: committed build used by `demo:testnet`
- `src/lib/sentinel-sdk.ts`: RPC client, x402 header helpers, receipt verification, deploy helpers
- `src/app/api/x402-merchant/route.ts`: demo merchant that verifies receipts on-chain
- `src/app/api/sandbox/route.ts`: dashboard sandbox actions
- `src/app/api/observatory/route.ts`: vault state and events for the dashboard
- `scripts/demo-testnet.ts`: command-line Testnet testbed
- `deployment.testnet.json`: published contract id, WASM hash and transaction hashes
