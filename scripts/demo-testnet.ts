import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import {
  approveEscalationOnChain,
  buildX402ChallengeHeaders,
  checkPolicyOnChain,
  createAgentSession,
  createSentinelFetch,
  deployContractFromWasm,
  depositToVault,
  executeGuardedSpend,
  fetchRecentEvents,
  fetchVaultState,
  freezeAgentOnChain,
  fundWithFriendbot,
  initializeVault,
  randomRequestIdHex,
  requestEscalationOnChain,
  unfreezeAgentOnChain,
  verifyPaymentReceipt,
} from "../src/lib/sentinel-sdk";
import { formatStroops, SENTINEL_CONFIG, xlmToStroops } from "../src/lib/config";

// Judge testbed. With no keys and no configuration it:
//   1. reads the published Testnet deployment and its recent contract events;
//   2. creates four fresh accounts funded by Friendbot, deploys the committed
//      WASM (contracts/wasm/sentinel402_agent_policy.wasm) as a new vault, and
//      runs every flow against that fresh contract with real Testnet writes.
// Keys are generated in memory for this run and never written to disk.

const WASM_PATH = path.resolve(process.cwd(), "contracts/wasm/sentinel402_agent_policy.wasm");
const explorer = (h: string) => SENTINEL_CONFIG.explorerBaseUrl + "/tx/" + h;
let failures = 0;

function expect(label: string, ok: boolean, detail = "") {
  console.log((ok ? "  PASS  " : "  FAIL  ") + label + (detail ? "  (" + detail + ")" : ""));
  if (!ok) failures++;
}

interface MerchantSpec {
  merchant: string;
  amountStroops: bigint;
}

function startDemoMerchant(
  contractId: string,
  routes: Record<string, MerchantSpec>
): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const spec = routes[req.url || ""];
      if (!spec) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const receipt = req.headers["x-payment-receipt"];
      const reqId = req.headers["x-payment-request-id"];
      if (typeof receipt === "string") {
        const check = await verifyPaymentReceipt({
          txHash: receipt,
          merchant: spec.merchant,
          amountStroops: spec.amountStroops,
          requestIdHex: typeof reqId === "string" ? reqId : null,
          contractId,
        });
        if (check.valid) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, receiptVerified: true, settledTxHash: receipt }));
          return;
        }
      }
      res.writeHead(
        402,
        buildX402ChallengeHeaders({
          protocol: "x402",
          merchant: spec.merchant,
          amountStroops: spec.amountStroops,
          resource: req.url || "/",
        })
      );
      res.end(JSON.stringify({ error: "Payment Required" }));
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 4020;
      resolve({ server, baseUrl: "http://127.0.0.1:" + port });
    });
  });
}

async function showPublishedDeployment() {
  console.log("\n=== Published Testnet deployment ===");
  console.log("Contract : " + SENTINEL_CONFIG.contractId);
  console.log("Explorer : " + SENTINEL_CONFIG.explorerBaseUrl + "/contract/" + SENTINEL_CONFIG.contractId);
  const state = await fetchVaultState();
  console.log("Ledger   : " + state.latestLedger);
  console.log("Vault    : " + formatStroops(state.vaultBalanceStroops) + " XLM");
  console.log(
    "Stats    : approved=" + state.stats.totalApprovedTxs +
      " blocked=" + state.stats.totalBlockedTxs +
      " escalationsApproved=" + state.stats.totalEscalationsApproved
  );
  if (state.session) {
    console.log(
      "Session  : perTxCap=" + formatStroops(state.session.perTxCapStroops) +
        " XLM dailyCap=" + formatStroops(state.session.dailyCapStroops) +
        " XLM frozen=" + state.session.frozen +
        " expiresAtMs=" + state.session.expiresAtMs
    );
  }
  const events = await fetchRecentEvents(SENTINEL_CONFIG.contractId, 20);
  console.log("Events   : " + events.length + " contract events in the RPC retention window");
  for (const ev of events.slice(0, 12)) {
    console.log("  - " + ev.type + " ledger=" + ev.ledger + " tx=" + ev.txHash);
  }
}

async function runFreshDeploymentFlows() {
  console.log("\n=== Fresh deployment with Friendbot-funded ephemeral accounts ===");
  if (!fs.existsSync(WASM_PATH)) {
    throw new Error("Missing " + WASM_PATH + ". Run: cd contracts && stellar contract build, then copy the wasm.");
  }
  const owner = Keypair.random();
  const agent = Keypair.random();
  const merchant = Keypair.random();
  const rogue = Keypair.random();
  await Promise.all([owner, agent, merchant, rogue].map((k) => fundWithFriendbot(k.publicKey())));
  console.log("Owner    : " + owner.publicKey());
  console.log("Agent    : " + agent.publicKey());
  console.log("Merchant : " + merchant.publicKey() + " (allowlisted)");
  console.log("Rogue    : " + rogue.publicKey() + " (not allowlisted)");

  const dep = await deployContractFromWasm(owner.secret(), fs.readFileSync(WASM_PATH));
  const cid = dep.contractId;
  console.log("Deployed : " + cid);
  console.log("  upload tx " + explorer(dep.uploadTx));
  console.log("  deploy tx " + explorer(dep.deployTx));

  const init = await initializeVault(owner.secret(), SENTINEL_CONFIG.tokenSacId, cid);
  console.log("Initialize tx " + explorer(init.txHash));
  const deposit = await depositToVault(owner.secret(), xlmToStroops(100), cid);
  console.log("Deposit 100 XLM tx " + explorer(deposit.txHash));
  const sess = await createAgentSession({
    ownerSecret: owner.secret(),
    agent: agent.publicKey(),
    perTxCapStroops: xlmToStroops(10),
    dailyCapStroops: xlmToStroops(100),
    ttlMs: 2_592_000_000n,
    allowlist: [merchant.publicKey()],
    label: "x402bot",
    contractId: cid,
  });
  console.log("Session (10 XLM/tx, 100 XLM/24h) tx " + explorer(sess.txHash));

  const { server, baseUrl } = await startDemoMerchant(cid, {
    "/x402/feed": { merchant: merchant.publicKey(), amountStroops: xlmToStroops(0.5) },
    "/x402/unlisted": { merchant: rogue.publicKey(), amountStroops: xlmToStroops(2) },
    "/x402/over-cap": { merchant: merchant.publicKey(), amountStroops: xlmToStroops(25) },
  });
  const sentinelFetch = createSentinelFetch({ agentSecret: agent.secret(), contractId: cid });

  try {
    console.log("\n--- Flow 1: allowlisted HTTP 402 payment, 0.5 XLM ---");
    const f1 = await sentinelFetch(baseUrl + "/x402/feed");
    console.log("  HTTP " + f1.response.status + "  tx " + (f1.payment ? explorer(f1.payment.txHash) : "-"));
    expect("Flow 1 approved on-chain", f1.payment?.outcome === "APPROVED");
    expect("Flow 1 merchant verified receipt and returned 200", f1.response.status === 200);

    console.log("\n--- Flow 2A: unlisted merchant, 2 XLM ---");
    const f2 = await sentinelFetch(baseUrl + "/x402/unlisted");
    console.log("  HTTP " + f2.response.status + "  reason=" + f2.payment?.reasonLabel + "  tx " + (f2.payment ? explorer(f2.payment.txHash) : "-"));
    expect("Flow 2A blocked with code 9 (merchant not allowlisted)", f2.payment?.outcome === "BLOCKED" && f2.payment.reasonCode === 9);
    expect("Flow 2A merchant still returns 402", f2.response.status === 402);

    console.log("\n--- Flow 2B: over per-tx cap, 25 XLM ---");
    const f3 = await sentinelFetch(baseUrl + "/x402/over-cap");
    console.log("  HTTP " + f3.response.status + "  reason=" + f3.payment?.reasonLabel + "  tx " + (f3.payment ? explorer(f3.payment.txHash) : "-"));
    expect("Flow 2B blocked with code 10 (per-tx cap)", f3.payment?.outcome === "BLOCKED" && f3.payment.reasonCode === 10);

    console.log("\n--- Escalation: agent requests owner approval for 15 XLM, owner approves ---");
    const escId = randomRequestIdHex();
    const pre = await checkPolicyOnChain(agent.publicKey(), merchant.publicKey(), xlmToStroops(15), cid);
    console.log("  check_policy: allowed=" + pre.allowed + " requiresEscalation=" + pre.requiresEscalation);
    const req = await requestEscalationOnChain({
      agentSecret: agent.secret(),
      merchant: merchant.publicKey(),
      amountStroops: xlmToStroops(15),
      requestIdHex: escId,
      ttlMs: 600_000n,
      contractId: cid,
    });
    console.log("  request tx " + explorer(req.txHash));
    const appr = await approveEscalationOnChain(owner.secret(), escId, cid);
    console.log("  approve tx " + explorer(appr.txHash));
    const rc = await verifyPaymentReceipt({
      txHash: appr.txHash,
      merchant: merchant.publicKey(),
      amountStroops: xlmToStroops(15),
      requestIdHex: escId,
      contractId: cid,
    });
    expect("Escalation approval settled 15 XLM (spend_approved event)", rc.valid, rc.reason);

    console.log("\n--- Flow 3: owner kill-switch ---");
    const fr = await freezeAgentOnChain(owner.secret(), agent.publicKey(), "killswitch", cid);
    console.log("  freeze tx " + explorer(fr.txHash));
    const f4 = await executeGuardedSpend({
      agentSecret: agent.secret(),
      merchant: merchant.publicKey(),
      amountStroops: xlmToStroops(0.5),
      protocol: "x402",
      contractId: cid,
    });
    console.log("  spend while frozen: " + f4.outcome + " reason=" + f4.reasonLabel + "  tx " + explorer(f4.txHash));
    expect("Spend while frozen blocked with code 7", f4.outcome === "BLOCKED" && f4.reasonCode === 7);
    const uf = await unfreezeAgentOnChain(owner.secret(), agent.publicKey(), cid);
    console.log("  unfreeze tx " + explorer(uf.txHash));
    const f5 = await executeGuardedSpend({
      agentSecret: agent.secret(),
      merchant: merchant.publicKey(),
      amountStroops: xlmToStroops(0.5),
      protocol: "x402",
      contractId: cid,
    });
    console.log("  spend after unfreeze: " + f5.outcome + "  tx " + explorer(f5.txHash));
    expect("Spend after unfreeze approved", f5.outcome === "APPROVED");

    const after = await fetchVaultState(cid, agent.publicKey());
    console.log(
      "\nFresh vault stats: approved=" + after.stats.totalApprovedTxs +
        " blocked=" + after.stats.totalBlockedTxs +
        " escalationsApproved=" + after.stats.totalEscalationsApproved +
        " balance=" + formatStroops(after.vaultBalanceStroops) + " XLM"
    );
  } finally {
    server.close();
  }
}

async function main() {
  console.log("Sentinel402 Testnet judge testbed (Protocol 30)");
  await showPublishedDeployment();
  if (process.argv.includes("--read-only")) return;
  await runFreshDeploymentFlows();
  console.log(failures === 0 ? "\nAll checks passed." : "\n" + failures + " check(s) failed.");
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
