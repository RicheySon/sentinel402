import { NextRequest, NextResponse } from "next/server";
import { buildX402ChallengeHeaders, verifyPaymentReceipt } from "@/lib/sentinel-sdk";
import { SENTINEL_CONFIG, xlmToStroops } from "@/lib/config";

export const dynamic = "force-dynamic";

// Demo merchant for the x402 flow. Challenges are stateless: the expected
// merchant, amount and request id are derived from the request, and a receipt is
// accepted only if the referenced Testnet transaction contains a matching
// spend_approved event from the policy contract. Receipts are not marked as
// consumed, so the same receipt can be replayed (see README "Honest scope").
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("mode") || "allowlisted";
  const merchant =
    mode === "rogue" ? SENTINEL_CONFIG.rogueMerchant : SENTINEL_CONFIG.allowlistedMerchant;
  const amountXlm = mode === "overcap" ? 25 : mode === "rogue" ? 2 : 0.5;
  const amountStroops = xlmToStroops(amountXlm);
  const receipt = req.headers.get("x-payment-receipt");

  if (receipt) {
    const check = await verifyPaymentReceipt({
      txHash: receipt,
      merchant,
      amountStroops,
      requestIdHex: req.headers.get("x-payment-request-id"),
    });
    if (check.valid) {
      return NextResponse.json({
        ok: true,
        unlocked: true,
        receiptVerified: true,
        verification: check.reason,
        settledTxHash: receipt,
        data: { feed: "demo-market-feed", timestampMs: Date.now() },
      });
    }
    const headers = buildX402ChallengeHeaders({
      protocol: "x402",
      merchant,
      amountStroops,
      resource: "/api/x402-merchant?mode=" + mode,
    });
    return NextResponse.json(
      { error: "Payment receipt rejected", reason: check.reason },
      { status: 402, headers }
    );
  }

  const headers = buildX402ChallengeHeaders({
    protocol: "x402",
    merchant,
    amountStroops,
    resource: "/api/x402-merchant?mode=" + mode,
    description: "Sentinel402 Testnet demo merchant challenge (" + amountXlm + " XLM)",
  });
  return NextResponse.json(
    {
      error: "Payment Required",
      protocol: "x402",
      merchant,
      amountXlm,
      contractId: SENTINEL_CONFIG.contractId,
    },
    { status: 402, headers }
  );
}
