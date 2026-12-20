import { NextRequest, NextResponse } from "next/server";
import {
  buildX402ChallengeHeaders,
  checkPolicyOnChain,
  executeGuardedSpend,
  freezeAgentOnChain,
  randomRequestIdHex,
  verifyPaymentReceipt,
  unfreezeAgentOnChain,
} from "@/lib/sentinel-sdk";
import { SENTINEL_CONFIG, xlmToStroops } from "@/lib/config";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SandboxFlow = "allowlisted_x402" | "rogue_merchant" | "over_cap" | "freeze" | "unfreeze";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { flow?: SandboxFlow };
    const flow = body.flow;
    const agentSecret = process.env.SENTINEL_AGENT_SECRET;
    const ownerSecret = process.env.SENTINEL_OWNER_SECRET;

    if (!agentSecret || !ownerSecret) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Sandbox is read-only — no server signer keys are configured. Set SENTINEL_OWNER_SECRET and SENTINEL_AGENT_SECRET to enable writes.",
        },
        { status: 503 }
      );
    }

    if (flow === "freeze") {
      const res = await freezeAgentOnChain(ownerSecret, SENTINEL_CONFIG.agentPublicKey, "killswitch");
      return NextResponse.json({
        ok: true,
        flow,
        summary: "Kill-switch pulled — the agent session is frozen on-chain.",
        txHash: res.txHash,
        ledger: res.ledger,
        explorerUrl: res.explorerUrl,
      });
    }

    if (flow === "unfreeze") {
      const res = await unfreezeAgentOnChain(ownerSecret, SENTINEL_CONFIG.agentPublicKey);
      return NextResponse.json({
        ok: true,
        flow,
        summary: "Session restored — the agent can spend under policy again.",
        txHash: res.txHash,
        ledger: res.ledger,
        explorerUrl: res.explorerUrl,
      });
    }

    const requestIdHex = randomRequestIdHex();
    let merchant: string = SENTINEL_CONFIG.allowlistedMerchant;
    let amountStroops = xlmToStroops(0.5);
    const protocol = "x402";
    let resource = "/api/x402-merchant?mode=allowlisted";

    if (flow === "rogue_merchant") {
      merchant = SENTINEL_CONFIG.rogueMerchant;
      amountStroops = xlmToStroops(2.0);
      resource = "/api/x402-merchant?mode=rogue";
    } else if (flow === "over_cap") {
      merchant = SENTINEL_CONFIG.allowlistedMerchant;
      amountStroops = xlmToStroops(25.0);
      resource = "/api/x402-merchant?mode=overcap";
    }

    const challengeHeaders = buildX402ChallengeHeaders({
      protocol,
      merchant,
      amountStroops,
      resource,
      requestIdHex,
    });

    // Step 1: Zero-fee Soroban pre-sign policy simulation
    const preSignCheck = await checkPolicyOnChain(
      SENTINEL_CONFIG.agentPublicKey,
      merchant,
      amountStroops
    );

    // Step 2: Execute atomic guarded_spend on Stellar Testnet
    const settlement = await executeGuardedSpend({
      agentSecret,
      merchant,
      amountStroops,
      protocol,
      requestIdHex,
    });

    // Step 3: the same receipt check the merchant endpoint (/api/x402-merchant)
    // performs: only an approved spend unlocks the resource.
    const receiptCheck =
      settlement.outcome === "APPROVED"
        ? await verifyPaymentReceipt({
            txHash: settlement.txHash,
            merchant,
            amountStroops,
            requestIdHex,
          })
        : { valid: false, reason: "Payment blocked by policy; no receipt issued" };

    return NextResponse.json({
      ok: true,
      flow,
      receiptCheck,
      httpChallengeStatus: 402,
      challengeHeaders,
      preSignCheck,
      settlement,
      finalApiStatus: receiptCheck.valid ? 200 : 402,
      summary:
        settlement.outcome === "APPROVED"
          ? `Approved — ${Number(amountStroops) / 1e7} XLM settled on Stellar Testnet. Receipt ${receiptCheck.valid ? "verified" : "not verified"} against the spend_approved event.`
          : `Blocked on-chain — 0 XLM moved. ${settlement.reasonLabel}.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "The sandbox flow could not complete.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
