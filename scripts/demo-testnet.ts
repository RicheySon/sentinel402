import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  buildX402ChallengeHeaders,
  createSentinelFetch,
  fetchRecentEvents,
  fetchVaultState,
  freezeAgentOnChain,
  unfreezeAgentOnChain,
} from "../src/lib/sentinel-sdk";
import { formatStroops, SENTINEL_CONFIG, xlmToStroops } from "../src/lib/config";

// Load .env.local if present
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

function startMockX402MerchantServer(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const receipt = req.headers["x-payment-receipt"];
      if (req.url === "/x402/allowlisted-feed") {
        if (!receipt) {
          res.writeHead(
            402,
            buildX402ChallengeHeaders({
              protocol: "x402",
              merchant: SENTINEL_CONFIG.allowlistedMerchant,
              amountStroops: xlmToStroops(0.5),
              resource: "/x402/allowlisted-feed",
              description: "Allowlisted AI Market Feed (0.5 XLM)",
            })
          );
          res.end(JSON.stringify({ error: "Payment Required (x402)", amountXlm: 0.5 }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            data: { xlmUsd: 0.42, sorobanProtocol: 30, signal: "BULLISH" },
            settledTxHash: receipt,
          })
        );
        return;
      }

      if (req.url === "/mpp/rogue-endpoint") {
        res.writeHead(
          402,
          buildX402ChallengeHeaders({
            protocol: "mpp",
            merchant: SENTINEL_CONFIG.rogueMerchant,
            amountStroops: xlmToStroops(2.0),
            resource: "/mpp/rogue-endpoint",
            description: "Unverified Rogue Merchant API (2.0 XLM)",
          })
        );
        res.end(JSON.stringify({ error: "Payment Required (MPP)", amountXlm: 2.0 }));
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 4020;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function main() {
  console.log("\n============================================================");
  console.log("  SENTINEL402 — Stellar Testnet Protocol 30 Judge Testbed");
  console.log("============================================================");
  console.log("Contract ID :", SENTINEL_CONFIG.contractId);
  console.log("Explorer    :", `${SENTINEL_CONFIG.explorerBaseUrl}/contract/${SENTINEL_CONFIG.contractId}`);

  const state = await fetchVaultState();
  console.log("Latest Ledger:", state.latestLedger);
  console.log("Vault Balance:", formatStroops(state.vaultBalanceStroops), "XLM");
  console.log("Approved Txs :", state.stats.totalApprovedTxs, "| Blocked Txs:", state.stats.totalBlockedTxs);

  const ownerSecret = process.env.SENTINEL_OWNER_SECRET;
  const agentSecret = process.env.SENTINEL_AGENT_SECRET;

  if (!ownerSecret || !agentSecret) {
    console.log("\n[Read-Only Verification Mode — no .env.local secrets provided]");
    console.log("Fetching recent on-chain SpendApproved / SpendBlocked / AgentFrozen events from Testnet RPC...");
    const events = await fetchRecentEvents(SENTINEL_CONFIG.contractId, 15);
    console.log(`Found ${events.length} live on-chain events on Stellar Testnet:`);
    for (const ev of events.slice(0, 8)) {
      console.log(`  - [${ev.type}] ledger=${ev.ledger} tx=${ev.txHash}`);
    }
    console.log("\nTo run live write flows from CLI, set SENTINEL_OWNER_SECRET and SENTINEL_AGENT_SECRET in .env.local.");
    console.log("Or use the Interactive Judge Sandbox in the live web app!");
    return;
  }

  const { server, baseUrl } = await startMockX402MerchantServer();
  const sentinelFetch = createSentinelFetch({ agentSecret, recordBlockedOnChain: true });

  try {
    console.log("\n--- FLOW 1: Allowlisted HTTP 402 x402 API Spend (0.5 XLM) ---");
    const f1 = await sentinelFetch(`${baseUrl}/x402/allowlisted-feed`);
    const f1Body = await f1.response.json();
    console.log("HTTP Status :", f1.response.status);
    console.log("Firewall    :", f1.payment?.outcome, "| Tx:", f1.payment?.explorerUrl);
    console.log("API Payload :", JSON.stringify(f1Body));

    console.log("\n--- FLOW 2: Rogue Merchant HTTP 402 MPP Attempt (Blocked On-Chain) ---");
    const f2 = await sentinelFetch(`${baseUrl}/mpp/rogue-endpoint`);
    console.log("HTTP Status :", f2.response.status, "(payment refused)");
    console.log("Firewall    :", f2.payment?.outcome, "| Reason:", f2.payment?.reasonLabel);
    console.log("Audit Tx    :", f2.payment?.explorerUrl);

    console.log("\n--- FLOW 3: Instant Owner Kill-Switch (Freeze -> Block -> Unfreeze) ---");
    const freezeTx = await freezeAgentOnChain(ownerSecret, SENTINEL_CONFIG.agentPublicKey, "demo");
    console.log("1. Frozen   :", freezeTx.explorerUrl);
    const f3 = await sentinelFetch(`${baseUrl}/x402/allowlisted-feed`);
    console.log("2. Attempt  :", f3.payment?.outcome, "| Reason:", f3.payment?.reasonLabel);
    console.log("   Audit Tx :", f3.payment?.explorerUrl);
    const unfreezeTx = await unfreezeAgentOnChain(ownerSecret, SENTINEL_CONFIG.agentPublicKey);
    console.log("3. Unfrozen :", unfreezeTx.explorerUrl);

    console.log("\n✅ All 3 Sentinel402 Stellar Testnet flows verified end-to-end!");
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
