import { NextRequest, NextResponse } from "next/server";
import { buildX402ChallengeHeaders } from "@/lib/sentinel-sdk";
import { SENTINEL_CONFIG, xlmToStroops } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const receipt = req.headers.get("x-payment-receipt");
  const mode = req.nextUrl.searchParams.get("mode") || "allowlisted";

  if (!receipt) {
    const merchant =
      mode === "rogue" ? SENTINEL_CONFIG.rogueMerchant : SENTINEL_CONFIG.allowlistedMerchant;
    const amountXlm = mode === "overcap" ? 25 : mode === "rogue" ? 2 : 0.5;
    const protocol = mode === "rogue" ? "mpp" : "x402";
    const headers = buildX402ChallengeHeaders({
      protocol,
      merchant,
      amountStroops: xlmToStroops(amountXlm),
      resource: `/api/x402-merchant?mode=${mode}`,
      description: `Sentinel402 Testnet Merchant Challenge (${amountXlm} XLM)`,
    });

    return NextResponse.json(
      {
        error: "Payment Required",
        protocol,
        merchant,
        amountXlm,
        contractId: SENTINEL_CONFIG.contractId,
      },
      { status: 402, headers }
    );
  }

  return NextResponse.json({
    ok: true,
    unlocked: true,
    settledTxHash: receipt,
    data: {
      feed: "stellar-protocol-30-alpha",
      xlmUsd: 0.42,
      timestampMs: Date.now(),
    },
  });
}
