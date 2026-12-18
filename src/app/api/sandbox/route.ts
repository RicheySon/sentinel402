import { NextRequest, NextResponse } from "next/server";
import {
  buildX402ChallengeHeaders,
  checkPolicyOnChain,
  executeGuardedSpend,
  freezeAgentOnChain,
  randomRequestIdHex,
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
            "Server-side Testnet sandbox signers are not configured. Set SENTINEL_OWNER_SECRET and SENTINEL_AGENT_SECRET.",
        },
        { status: 503 }
      );
    }

    if (flow === "freeze") {
      const res = await freezeAgentOnChain(ownerSecret, SENTINEL_CONFIG.agentPublicKey, "killswitch");
      return NextResponse.json({
        ok: true,
        flow,
        summary: "Owner triggered instant on-chain kill-switch (agent session FROZEN).",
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
        summary: "Owner unfroze agent session on-chain (delegated spending restored).",
        txHash: res.txHash,
        ledger: res.ledger,
        explorerUrl: res.explorerUrl,
      });
    }

    const requestIdHex = randomRequestIdHex();
    let merchant: string = SENTINEL_CONFIG.allowlistedMerchant;
    let amountStroops = xlmToStroops(0.5);
    let protocol: "x402" | "mpp" = "x402";
    let resource = "/api/x402-merchant?mode=allowlisted";

    if (flow === "rogue_merchant") {
      merchant = SENTINEL_CONFIG.rogueMerchant;
      amountStroops = xlmToStroops(2.0);
      protocol = "mpp";
      resource = "/api/x402-merchant?mode=rogue";
    } else if (flow === "over_cap") {
      merchant = SENTINEL_CONFIG.allowlistedMerchant;
      amountStroops = xlmToStroops(25.0);
      protocol = "x402";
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

    return NextResponse.json({
      ok: true,
      flow,
      httpChallengeStatus: 402,
      challengeHeaders,
      preSignCheck,
      settlement,
      finalApiStatus: settlement.outcome === "APPROVED" ? 200 : 402,
      summary:
        settlement.outcome === "APPROVED"
          ? `HTTP 402 settled on Stellar Testnet (${Number(amountStroops) / 1e7} XLM) → API returned 200 OK.`
          : `Firewall BLOCKED payment on-chain (0 XLM moved): ${settlement.reasonLabel}.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sandbox execution failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
