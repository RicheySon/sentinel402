import { NextResponse } from "next/server";
import { fetchRecentEvents, fetchVaultState } from "@/lib/sentinel-sdk";
import { SENTINEL_CONFIG } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [vault, events] = await Promise.all([
      fetchVaultState(SENTINEL_CONFIG.contractId, SENTINEL_CONFIG.agentPublicKey),
      fetchRecentEvents(SENTINEL_CONFIG.contractId, 40),
    ]);
    return NextResponse.json({
      ok: true,
      vault,
      events,
      sandboxEnabled: Boolean(process.env.SENTINEL_AGENT_SECRET && process.env.SENTINEL_OWNER_SECRET),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not read the observatory state";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
