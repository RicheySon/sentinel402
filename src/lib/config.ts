import deployment from "../../deployment.testnet.json";

export const SENTINEL_CONFIG = {
  network: process.env.NEXT_PUBLIC_STELLAR_NETWORK || deployment.network,
  networkPassphrase: deployment.networkPassphrase,
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL || deployment.rpcUrl,
  horizonUrl: deployment.horizonUrl,
  explorerBaseUrl: deployment.explorerBaseUrl,
  contractId: process.env.NEXT_PUBLIC_CONTRACT_ID || deployment.contractId,
  tokenSacId: process.env.NEXT_PUBLIC_TOKEN_SAC_ID || deployment.tokenSacId,
  tokenSymbol: deployment.tokenSymbol,
  tokenDecimals: deployment.tokenDecimals,
  ownerPublicKey: process.env.NEXT_PUBLIC_OWNER_PUBLIC_KEY || deployment.accounts.owner,
  agentPublicKey: process.env.NEXT_PUBLIC_AGENT_PUBLIC_KEY || deployment.accounts.agent,
  allowlistedMerchant:
    process.env.NEXT_PUBLIC_ALLOWLISTED_MERCHANT || deployment.accounts.allowlistedMerchant,
  rogueMerchant: process.env.NEXT_PUBLIC_ROGUE_MERCHANT || deployment.accounts.rogueMerchant,
  verifiedTxHashes: deployment.verifiedTxHashes,
} as const;

export const FIREWALL_REASON_MAP: Record<number, { code: string; label: string; severity: "ok" | "warn" | "critical" }> = {
  0: { code: "OK", label: "Policy Passed", severity: "ok" },
  1: { code: "ALREADY_INIT", label: "Contract Already Initialized", severity: "warn" },
  2: { code: "NOT_INIT", label: "Contract Not Initialized", severity: "critical" },
  3: { code: "INVALID_AMOUNT", label: "Invalid Spend Amount", severity: "warn" },
  4: { code: "INVALID_POLICY", label: "Invalid Policy Parameters", severity: "warn" },
  5: { code: "SESSION_NOT_FOUND", label: "Agent Session Not Found", severity: "critical" },
  6: { code: "GLOBAL_FROZEN", label: "Global Circuit-Breaker Active", severity: "critical" },
  7: { code: "AGENT_FROZEN", label: "Kill-Switch Active (Agent Frozen)", severity: "critical" },
  8: { code: "SESSION_EXPIRED", label: "CAP-88 Millisecond Session TTL Expired", severity: "critical" },
  9: { code: "MERCHANT_NOT_ALLOWLISTED", label: "Merchant Not in On-Chain Allowlist", severity: "critical" },
  10: { code: "PER_TX_CAP_EXCEEDED", label: "Per-Transaction Spend Cap Exceeded", severity: "warn" },
  11: { code: "DAILY_CAP_EXCEEDED", label: "Rolling 24h Daily Spend Cap Exceeded", severity: "critical" },
  12: { code: "DUPLICATE_REQUEST", label: "Replay Detected (Duplicate Request ID)", severity: "critical" },
  13: { code: "INSUFFICIENT_VAULT", label: "Insufficient Vault Balance", severity: "critical" },
  14: { code: "ESCALATION_NOT_FOUND", label: "Escalation Request Not Found", severity: "warn" },
  15: { code: "ESCALATION_EXPIRED", label: "Escalation 60s ms-TTL Expired", severity: "warn" },
  16: { code: "ESCALATION_SETTLED", label: "Escalation Already Settled", severity: "warn" },
};

export function formatStroops(stroops: string | number | bigint, decimals = 7): string {
  const val = typeof stroops === "bigint" ? stroops : BigInt(stroops || 0);
  const divisor = BigInt(10 ** decimals);
  const whole = val / divisor;
  const frac = (val % divisor).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole.toString();
}

export function xlmToStroops(xlm: number): bigint {
  return BigInt(Math.round(xlm * 1e7));
}

export function shortAddr(addr: string, chars = 6): string {
  if (!addr || addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}...${addr.slice(-chars)}`;
}
