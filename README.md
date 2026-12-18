# Sentinel402

On-chain spending policy vault for AI agents that pay HTTP 402 (x402) APIs on Stellar.

Built for Stellar Hacks: Full Orbit (December 2026) on Stellar Testnet, Protocol 30.

- Live app: https://sentinel402.vercel.app
- Source: https://github.com/RicheySon/sentinel402

## What it does

An owner deposits XLM into a Soroban contract and registers an agent's Stellar public key with a spending policy. When the agent pays, it calls the contract and signs with its own key. The contract checks the policy before moving any funds:

- per-transaction cap
- rolling 24-hour budget (86,400,000 ms window)
- merchant allowlist
- session expiry
- owner kill-switch per agent, and a global freeze
- replay protection by 32-byte request id

If a payment is above the per-transaction cap but still inside the daily budget, the agent can open an escalation, and the owner can approve it before it expires.

The agent never holds the owner's key. The owner can withdraw the vault balance at any time.

### Who it is for

Teams that give autonomous agents a budget to buy API calls or data, and want the spending limits enforced on-chain instead of only in the agent's own code.

## How authorization works

The agent key is an ordinary Stellar account (G...). The contract calls `agent.require_auth()` on spend and escalation requests, and `owner.require_auth()` on policy changes, freezes, withdrawals and escalation approvals. The policy is stored in contract storage keyed by the agent address.

This is not a custom account contract. There is no `__check_auth`, and Protocol 27 delegated signers are not used.

## Payment flow

1. The agent requests a resource. The merchant answers `402 Payment Required` with `X-Payment-*` headers naming the merchant address, amount in stroops, asset and a request id.
2. The client middleware (`createSentinelFetch` in `src/lib/sentinel-sdk.ts`) simulates `check_policy` without submitting a transaction.
3. It submits `guarded_spend`. If every rule passes, the contract transfers the amount to the merchant and emits `spend_approved`. If a rule fails, no tokens move, and the contract emits `spend_blocked` with a reason code. The blocked attempt is still recorded on-chain as a successful transaction.
4. On approval, the client retries the request with `X-Payment-Receipt: <tx hash>`. The demo merchant looks up the transaction on Soroban RPC and accepts it only if it contains a `spend_approved` event from the policy contract for the expected merchant and amount. If the retry also sends `X-Payment-Request-Id`, that id must match the event too; the merchant is stateless, so it cannot require this header or remember which ids it issued.

The headers are a small custom format modelled on the x402 pattern. No x402 or MPP SDK is used.

## Architecture

```text
Agent (own Stellar key)
  |  GET resource
  v
Merchant  -- 402 + X-Payment-* headers
  |
  v
Client middleware (src/lib/sentinel-sdk.ts)
  |  simulate check_policy
  |  submit guarded_spend (signed by agent)
  v
AgentPolicySmartAccount  (Soroban contract)
  |-- per-tx cap, 24h budget, allowlist
  |-- session expiry, kill-switch, global freeze
  |-- escalation request / owner approval
  |-- events: spend_approved, spend_blocked, agent_frozen, ...
  v
Next.js dashboard reads state and getEvents from Soroban RPC
```

## Testnet deployment

| Item | Value |
|---|---|
| Network | Stellar Testnet |
| Contract | [CCJVYNNIKKYNL2XFDITATFALFQCHQVDKLAYPO4NFBA4IFOL43OWJCO3X](https://stellar.expert/explorer/testnet/contract/CCJVYNNIKKYNL2XFDITATFALFQCHQVDKLAYPO4NFBA4IFOL43OWJCO3X) |
| WASM hash | `7a9154a335d4a8e2d042f87b5974aea2b46784a1e1969d2910b5d96377f6c763` (committed at `contracts/wasm/sentinel402_agent_policy.wasm`; rebuild with `stellar contract build`) |
| Token | Native XLM SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Session | 10 XLM per transaction, 100 XLM per 24h, one allowlisted merchant |

Earlier deployments, no longer used by the app: `CD5JJXK6OD767DXTKY246IGAOMRSOOI2UG2HT3QR3VUYIAIEWRTBTXID` (hardened code with older doc comments, same logic) and `CCRQ3OWTH5KTVMXTP55O6SAU6CXNSJBUCAHFCRPOZYIMRXKGQXSTCFQR` (before the security fixes).

### Transactions on the current contract

All hashes below were checked as successful on Horizon Testnet.

| Step | Result | Transaction |
|---|---|---|
| Deploy | WASM already on Testnet, upload skipped | [2bace8fe](https://stellar.expert/explorer/testnet/tx/2bace8feb5cf41fe3f670ab87bfbb0c3f93f55104dcd4a02226bffd744be3db4) |
| Initialize | owner and token set | [6ea691ad](https://stellar.expert/explorer/testnet/tx/6ea691add9eb7e0ceba079a37e2db6401ded58cbf64f9adb6905a7b9a26b3638) |
| Deposit | 500 XLM into vault | [8f9a70f4](https://stellar.expert/explorer/testnet/tx/8f9a70f4a7825447bc5701e474fc96a1554529a6ad700203076d970a91909d91) |
| Create session | policy stored | [71360a6e](https://stellar.expert/explorer/testnet/tx/71360a6eecfdbed2227dc3dacf092e95c243836cb444586a5f11284e403e6e70) |
| Flow 1: allowed payment | 0.5 XLM, `spend_approved` | [077aa300](https://stellar.expert/explorer/testnet/tx/077aa300717fdeb97830def9b0fa953e7d598215927910d8b403624bf60589a2) |
| Flow 2A: unlisted merchant | blocked, code 9, 0 XLM moved | [eeae11f7](https://stellar.expert/explorer/testnet/tx/eeae11f79a004d84fb826c9b4b4f7cc29333c58c674bab16bce6325b766f6d56) |
| Flow 2B: 25 XLM over 10 XLM cap | blocked, code 10, 0 XLM moved | [96258095](https://stellar.expert/explorer/testnet/tx/96258095dfa6b0433665ecf282278d027878a1ea8f171510744d5184d0614253) |
| Escalation requested | 15 XLM, agent signed | [45410860](https://stellar.expert/explorer/testnet/tx/45410860a8edda763f61c96da2abd856f0214b8738048e4d5b00865e7c1af1ba) |
| Escalation approved | 15 XLM paid, owner signed | [ce8b1470](https://stellar.expert/explorer/testnet/tx/ce8b1470be52269a77893c1eb0acd72655a87b391b2476193ba147bdb1136e0e) |
| Flow 3: kill-switch | `agent_frozen` | [313ac272](https://stellar.expert/explorer/testnet/tx/313ac2722fcf510e215c67eac4899dc2179142b5f39368abd79e68436ee1fca5) |
| Flow 3: payment while frozen | blocked, code 7, 0 XLM moved | [a53e9bbd](https://stellar.expert/explorer/testnet/tx/a53e9bbde53f97258ce2c11d6dc483400463e0f2c259b1e4d4a06db383e55708) |
| Flow 3: unfreeze | `agent_unfrozen` | [93cfbb80](https://stellar.expert/explorer/testnet/tx/93cfbb8013390788e112b4260c1b69e0f5aecf4b83609f59e73d192bd9162a77) |

### Policy reason codes

| Code | Meaning |
|---|---|
| 6 | Global freeze active |
| 7 | Agent frozen by kill-switch |
| 8 | Session expired |
| 9 | Merchant not allowlisted |
| 10 | Per-transaction cap exceeded |
| 11 | 24h budget exceeded |
| 12 | Duplicate request id |

## How to run

Requirements: Node.js 22 or newer. Rust with the `wasm32v1-none` target and Stellar CLI 30.x are needed only for the contract tests and builds.

```bash
npm install
npm run demo:testnet
```

`npm run demo:testnet` needs no keys or `.env` file. It reads the published deployment above, then creates four new Testnet accounts with Friendbot, deploys the committed WASM as a fresh vault, and runs the allowed, blocked, escalation and kill-switch flows against it with real transactions. It prints each transaction link and exits non-zero if a check fails. Add `-- --read-only` to only read the published deployment.

Other commands:

```bash
npm run test:contracts     # cargo test, 14 tests
npm run test:middleware    # header parsing and formatting tests
npm run build              # Next.js production build
npm run dev                # dashboard at http://localhost:3000
```

To rebuild the contract:

```bash
cd contracts && stellar contract build
cp target/wasm32v1-none/release/sentinel402_agent_policy.wasm wasm/
```

### Web dashboard

The dashboard shows vault balance, session policy, budget use, session expiry countdown and recent contract events from Soroban RPC, refreshed every 15 seconds. The sandbox buttons submit real Testnet transactions for flows 1, 2A, 2B and the kill-switch. They are signed by Testnet demo keys stored as server environment variables on the hosted app, so a visitor does not need a wallet.

## Honest scope

- Testnet only. The vault uses the native XLM SAC; `initialize` accepts any SAC token address.
- Time: `soroban-sdk` 30.0.0 exposes ledger close time in seconds. The contract stores expiries in milliseconds as `timestamp * 1000`, so expiry is enforced at ledger-close (second) granularity.
- Authorization: ordinary account signatures via `require_auth`, as described above. No custom account, passkeys or Protocol 27 delegation.
- Payments: custom `X-Payment-*` headers following the x402 pattern. The x402 reference libraries and MPP are not integrated, and there are no payment channels or streaming payments.
- Demo merchant: `/api/x402-merchant` verifies receipts on-chain, but it is stateless and does not record used receipts, so a valid receipt can be presented again. It also serves fixed demo data.
- Escalation: implemented in the contract and covered by tests and the CLI demo. The web dashboard does not have an escalation button.
- Hosted sandbox: anyone can press the sandbox buttons. They only act on this Testnet demo vault with Testnet XLM.
- `guarded_spend` records blocked attempts on-chain, which costs a transaction fee even though no tokens move. The client can skip this by setting `recordBlockedOnChain: false`, in which case a blocked attempt is only reported locally.
- Session expiry (Flow 3 by TTL) is covered by the Rust tests; the live Testnet runs demonstrate the kill-switch.

## Contributors

- Godrich Armah (Royale Alaka), [@RicheySon](https://github.com/RicheySon)
- dcablorh, [@dcablorh](https://github.com/dcablorh)
- Richmond Andoh, [@Richmond-Andoh](https://github.com/Richmond-Andoh)

## License

MIT. See [LICENSE](LICENSE).
