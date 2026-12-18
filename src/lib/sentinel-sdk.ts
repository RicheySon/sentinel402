import crypto from "node:crypto";
import {
  Address,
  Contract,
  Operation,
  StrKey,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { FIREWALL_REASON_MAP, SENTINEL_CONFIG } from "./config";

export interface X402Challenge {
  protocol: string;
  merchant: string;
  amountStroops: bigint;
  asset: string;
  requestIdHex: string;
  resource: string;
  description?: string;
}

export interface VaultState {
  contractId: string;
  tokenSacId: string;
  owner: string;
  globalFrozen: boolean;
  vaultBalanceStroops: string;
  stats: {
    totalApprovedTxs: number;
    totalBlockedTxs: number;
    totalEscalationsApproved: number;
    totalVolumeSettledStroops: string;
    activeSessions: number;
  };
  session: {
    agent: string;
    label: string;
    perTxCapStroops: string;
    dailyCapStroops: string;
    spentInEpochStroops: string;
    epochStartMs: number;
    createdAtMs: number;
    expiresAtMs: number;
    frozen: boolean;
    allowlist: string[];
    txCount: number;
    blockedCount: number;
  } | null;
  latestLedger: number;
  fetchedAtMs: number;
}

export interface ObservatoryEvent {
  id: string;
  type: string;
  txHash: string;
  ledger: number;
  ledgerClosedAt: string;
  agent?: string;
  merchant?: string;
  amountStroops?: string;
  protocol?: string;
  reasonCode?: number;
  reasonLabel?: string;
  label?: string;
  frozen?: boolean;
  explorerUrl: string;
}

export interface PolicyCheckResult {
  allowed: boolean;
  reasonCode: number;
  reasonCodeName: string;
  reasonLabel: string;
  remainingDailyCapStroops: string;
  ttlRemainingMs: number;
  requiresEscalation: boolean;
}

export interface GuardedSpendResult {
  outcome: "APPROVED" | "BLOCKED";
  txHash: string;
  ledger: number;
  explorerUrl: string;
  merchant: string;
  amountStroops: string;
  protocol: string;
  requestIdHex: string;
  reasonCode: number;
  reasonLabel: string;
  remainingDailyCapStroops?: string;
}

export function getRpcServer(rpcUrl = SENTINEL_CONFIG.rpcUrl): rpc.Server {
  return new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
}

export function randomRequestIdHex(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function buildX402ChallengeHeaders(challenge: {
  protocol: string;
  merchant: string;
  amountStroops: bigint | string;
  resource: string;
  requestIdHex?: string;
  description?: string;
}): Record<string, string> {
  const reqId = challenge.requestIdHex || randomRequestIdHex();
  return {
    "WWW-Authenticate": `${challenge.protocol.toUpperCase()} realm="stellar-testnet", contract="${SENTINEL_CONFIG.contractId}"`,
    "X-Payment-Required": "true",
    "X-Payment-Protocol": challenge.protocol,
    "X-Payment-Network": "stellar-testnet",
    "X-Payment-Asset": SENTINEL_CONFIG.tokenSymbol,
    "X-Payment-Merchant": challenge.merchant,
    "X-Payment-Amount-Stroops": challenge.amountStroops.toString(),
    "X-Payment-Request-Id": reqId,
    "X-Payment-Resource": challenge.resource,
    ...(challenge.description ? { "X-Payment-Description": challenge.description } : {}),
  };
}

export function parseX402Challenge(headers: Headers | Record<string, string | undefined>): X402Challenge | null {
  const get = (key: string): string | null => {
    if (headers instanceof Headers) return headers.get(key);
    const found = Object.entries(headers).find(([k]) => k.toLowerCase() === key.toLowerCase());
    return found?.[1] ?? null;
  };

  if (get("x-payment-required") !== "true") return null;
  const merchant = get("x-payment-merchant");
  const amountRaw = get("x-payment-amount-stroops");
  const requestIdHex = get("x-payment-request-id") || randomRequestIdHex();
  // Free-form label recorded on-chain in the spend event (defaults to "x402").
  const protocolRaw = (get("x-payment-protocol") || "x402").toLowerCase();
  const protocol = /^[a-z0-9_]{1,32}$/.test(protocolRaw) ? protocolRaw : "x402";
  const asset = get("x-payment-asset") || SENTINEL_CONFIG.tokenSymbol;
  const resource = get("x-payment-resource") || "/";
  const description = get("x-payment-description") || undefined;

  if (!merchant || !amountRaw) return null;
  return {
    protocol,
    merchant,
    amountStroops: BigInt(amountRaw),
    asset,
    requestIdHex,
    resource,
    description,
  };
}

async function simulateReadOnly<T>(
  server: rpc.Server,
  contractId: string,
  sourcePublicKey: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<T> {
  const account = await server.getAccount(sourcePublicKey);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    const errMsg = rpc.Api.isSimulationError(sim) ? sim.error : "Simulation failed";
    throw new Error(`Soroban simulate ${method} failed: ${errMsg}`);
  }
  return scValToNative(sim.result.retval) as T;
}

async function invokeContractWrite<T>(
  server: rpc.Server,
  contractId: string,
  signerSecret: string,
  method: string,
  args: xdr.ScVal[]
): Promise<{ hash: string; ledger: number; result: T }> {
  const kp = Keypair.fromSecret(signerSecret);
  const account = await server.getAccount(kp.publicKey());
  const contract = new Contract(contractId);

  const builtTx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(builtTx);
  prepared.sign(kp);

  const sendRes = await server.sendTransaction(prepared);
  if (sendRes.status === "ERROR") {
    throw new Error(`sendTransaction ${method} failed: ${JSON.stringify(sendRes.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    const txRes = await server.getTransaction(sendRes.hash);
    if (txRes.status === "SUCCESS") {
      const retval = txRes.returnValue ? (scValToNative(txRes.returnValue) as T) : (undefined as T);
      return { hash: sendRes.hash, ledger: txRes.ledger, result: retval };
    }
    if (txRes.status === "FAILED") {
      throw new Error(`Transaction ${sendRes.hash} failed on-chain`);
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(`Timed out waiting for transaction ${sendRes.hash}`);
}

export async function fetchVaultState(
  contractId = SENTINEL_CONFIG.contractId,
  agentPublicKey = SENTINEL_CONFIG.agentPublicKey
): Promise<VaultState> {
  const server = getRpcServer();
  const [latestLedgerInfo, config, stats, balance, session] = await Promise.all([
    server.getLatestLedger(),
    simulateReadOnly<{ owner: string; token: string; global_frozen: boolean }>(
      server,
      contractId,
      SENTINEL_CONFIG.ownerPublicKey,
      "get_config"
    ),
    simulateReadOnly<{
      total_approved_txs: bigint;
      total_blocked_txs: bigint;
      total_escalations_approved: bigint;
      total_volume_settled: bigint;
      active_sessions: number;
    }>(server, contractId, SENTINEL_CONFIG.ownerPublicKey, "get_stats"),
    simulateReadOnly<bigint>(server, contractId, SENTINEL_CONFIG.ownerPublicKey, "vault_balance"),
    simulateReadOnly<{
      agent: string;
      label: string;
      per_tx_cap: bigint;
      daily_cap: bigint;
      spent_in_epoch: bigint;
      epoch_start_ms: bigint;
      created_at_ms: bigint;
      expires_at_ms: bigint;
      frozen: boolean;
      allowlist: string[];
      tx_count: bigint;
      blocked_count: bigint;
    }>(server, contractId, SENTINEL_CONFIG.ownerPublicKey, "get_session", [
      new Address(agentPublicKey).toScVal(),
    ]).catch(() => null),
  ]);

  return {
    contractId,
    tokenSacId: config.token,
    owner: config.owner,
    globalFrozen: config.global_frozen,
    vaultBalanceStroops: balance.toString(),
    stats: {
      totalApprovedTxs: Number(stats.total_approved_txs),
      totalBlockedTxs: Number(stats.total_blocked_txs),
      totalEscalationsApproved: Number(stats.total_escalations_approved),
      totalVolumeSettledStroops: stats.total_volume_settled.toString(),
      activeSessions: Number(stats.active_sessions),
    },
    session: session
      ? {
          agent: session.agent,
          label: String(session.label),
          perTxCapStroops: session.per_tx_cap.toString(),
          dailyCapStroops: session.daily_cap.toString(),
          spentInEpochStroops: session.spent_in_epoch.toString(),
          epochStartMs: Number(session.epoch_start_ms),
          createdAtMs: Number(session.created_at_ms),
          expiresAtMs: Number(session.expires_at_ms),
          frozen: Boolean(session.frozen),
          allowlist: session.allowlist,
          txCount: Number(session.tx_count),
          blockedCount: Number(session.blocked_count),
        }
      : null,
    latestLedger: latestLedgerInfo.sequence,
    fetchedAtMs: Date.now(),
  };
}

export async function checkPolicyOnChain(
  agentPublicKey: string,
  merchantPublicKey: string,
  amountStroops: bigint,
  contractId = SENTINEL_CONFIG.contractId
): Promise<PolicyCheckResult> {
  const server = getRpcServer();
  const res = await simulateReadOnly<{
    allowed: boolean;
    reason_code: number;
    remaining_daily_cap: bigint;
    ttl_remaining_ms: bigint;
    requires_escalation: boolean;
  }>(server, contractId, agentPublicKey, "check_policy", [
    new Address(agentPublicKey).toScVal(),
    new Address(merchantPublicKey).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" }),
  ]);

  const reason = FIREWALL_REASON_MAP[res.reason_code] || {
    code: `CODE_${res.reason_code}`,
    label: `Policy Code ${res.reason_code}`,
  };

  return {
    allowed: res.allowed,
    reasonCode: res.reason_code,
    reasonCodeName: reason.code,
    reasonLabel: reason.label,
    remainingDailyCapStroops: res.remaining_daily_cap.toString(),
    ttlRemainingMs: Number(res.ttl_remaining_ms),
    requiresEscalation: res.requires_escalation,
  };
}

export async function executeGuardedSpend(params: {
  agentSecret: string;
  merchant: string;
  amountStroops: bigint;
  protocol: string;
  requestIdHex?: string;
  contractId?: string;
}): Promise<GuardedSpendResult> {
  const server = getRpcServer();
  const contractId = params.contractId || SENTINEL_CONFIG.contractId;
  const kp = Keypair.fromSecret(params.agentSecret);
  const requestIdHex = params.requestIdHex || randomRequestIdHex();
  const reqBytes = Buffer.from(requestIdHex, "hex");
  if (reqBytes.length !== 32) {
    throw new Error("requestIdHex must be 32 bytes (64 hex chars)");
  }

  const { hash, ledger, result } = await invokeContractWrite<
    [string, Record<string, unknown> | number]
  >(server, contractId, params.agentSecret, "guarded_spend", [
    new Address(kp.publicKey()).toScVal(),
    new Address(params.merchant).toScVal(),
    nativeToScVal(params.amountStroops, { type: "i128" }),
    nativeToScVal(reqBytes, { type: "bytes" }),
    nativeToScVal(params.protocol, { type: "symbol" }),
  ]);

  const variant = Array.isArray(result) ? result[0] : "Unknown";
  if (variant === "Approved") {
    const receipt = result[1] as { remaining_daily_cap?: bigint };
    return {
      outcome: "APPROVED",
      txHash: hash,
      ledger,
      explorerUrl: `${SENTINEL_CONFIG.explorerBaseUrl}/tx/${hash}`,
      merchant: params.merchant,
      amountStroops: params.amountStroops.toString(),
      protocol: params.protocol,
      requestIdHex,
      reasonCode: 0,
      reasonLabel: FIREWALL_REASON_MAP[0].label,
      remainingDailyCapStroops: receipt?.remaining_daily_cap?.toString(),
    };
  }

  const reasonCode = typeof result?.[1] === "number" ? result[1] : Number(result?.[1] ?? 9);
  const reason = FIREWALL_REASON_MAP[reasonCode] || { label: `Blocked (${reasonCode})` };
  return {
    outcome: "BLOCKED",
    txHash: hash,
    ledger,
    explorerUrl: `${SENTINEL_CONFIG.explorerBaseUrl}/tx/${hash}`,
    merchant: params.merchant,
    amountStroops: params.amountStroops.toString(),
    protocol: params.protocol,
    requestIdHex,
    reasonCode,
    reasonLabel: reason.label,
  };
}

export async function freezeAgentOnChain(
  ownerSecret: string,
  agentPublicKey = SENTINEL_CONFIG.agentPublicKey,
  reason = "killswitch",
  contractId = SENTINEL_CONFIG.contractId
): Promise<{ txHash: string; ledger: number; explorerUrl: string }> {
  const server = getRpcServer();
  const { hash, ledger } = await invokeContractWrite(
    server,
    contractId,
    ownerSecret,
    "freeze_agent",
    [
      new Address(agentPublicKey).toScVal(),
      nativeToScVal(reason, { type: "symbol" }),
    ]
  );
  return {
    txHash: hash,
    ledger,
    explorerUrl: `${SENTINEL_CONFIG.explorerBaseUrl}/tx/${hash}`,
  };
}

export async function unfreezeAgentOnChain(
  ownerSecret: string,
  agentPublicKey = SENTINEL_CONFIG.agentPublicKey,
  contractId = SENTINEL_CONFIG.contractId
): Promise<{ txHash: string; ledger: number; explorerUrl: string }> {
  const server = getRpcServer();
  const { hash, ledger } = await invokeContractWrite(
    server,
    contractId,
    ownerSecret,
    "unfreeze_agent",
    [new Address(agentPublicKey).toScVal()]
  );
  return {
    txHash: hash,
    ledger,
    explorerUrl: `${SENTINEL_CONFIG.explorerBaseUrl}/tx/${hash}`,
  };
}

export async function fetchRecentEvents(
  contractId = SENTINEL_CONFIG.contractId,
  limit = 40
): Promise<ObservatoryEvent[]> {
  const server = getRpcServer();
  const [latest, health] = await Promise.all([
    server.getLatestLedger(),
    server.getHealth().catch(() => null),
  ]);
  const oldestAllowed =
    health && "oldestLedger" in health && typeof health.oldestLedger === "number"
      ? health.oldestLedger
      : Math.max(1, latest.sequence - 5000);
  const startLedger = Math.max(oldestAllowed, latest.sequence - 10000);

  const res = await server.getEvents({
    startLedger,
    filters: [
      {
        type: "contract",
        contractIds: [contractId],
      },
    ],
    limit,
  });

  const events: ObservatoryEvent[] = [];
  for (const ev of res.events || []) {
    try {
      const topics = ev.topic.map((t) => scValToNative(t));
      const rawValue = scValToNative(ev.value) as Record<string, unknown>;
      const eventName = String(topics[0] || "event");
      const agent = typeof topics[1] === "string" ? topics[1] : undefined;
      const merchant = typeof topics[2] === "string" ? topics[2] : undefined;
      const reasonCode =
        rawValue && typeof rawValue === "object" && "reason_code" in rawValue
          ? Number(rawValue.reason_code)
          : undefined;
      const amountVal =
        rawValue && typeof rawValue === "object" && "amount" in rawValue
          ? String(rawValue.amount)
          : undefined;
      const protocolVal =
        rawValue && typeof rawValue === "object" && "protocol" in rawValue
          ? String(rawValue.protocol)
          : undefined;
      const labelVal =
        rawValue && typeof rawValue === "object" && "label" in rawValue
          ? String(rawValue.label)
          : undefined;
      const frozenVal =
        rawValue && typeof rawValue === "object" && "frozen" in rawValue
          ? Boolean(rawValue.frozen)
          : undefined;

      events.push({
        id: ev.id,
        type: eventName,
        txHash: ev.txHash,
        ledger: ev.ledger,
        ledgerClosedAt: ev.ledgerClosedAt,
        agent,
        merchant,
        amountStroops: amountVal,
        protocol: protocolVal,
        reasonCode,
        reasonLabel:
          reasonCode !== undefined
            ? FIREWALL_REASON_MAP[reasonCode]?.label || `Code ${reasonCode}`
            : undefined,
        label: labelVal,
        frozen: frozenVal,
        explorerUrl: `${SENTINEL_CONFIG.explorerBaseUrl}/tx/${ev.txHash}`,
      });
    } catch {
      // Skip malformed event
    }
  }

  return events.reverse();
}

/**
 * x402 Agent Pre-Sign Policy Middleware Fetch Wrapper.
 * Intercepts HTTP 402 Payment Required challenges, screens against on-chain Soroban policy,
 * settles via guarded_spend on Stellar Testnet, and retries with X-Payment-Receipt.
 */
export function createSentinelFetch(options: {
  agentSecret: string;
  contractId?: string;
  recordBlockedOnChain?: boolean;
}) {
  const agentPub = Keypair.fromSecret(options.agentSecret).publicKey();

  return async function sentinelFetch(
    url: string,
    init?: RequestInit
  ): Promise<{
    response: Response;
    payment?: GuardedSpendResult;
    preSignCheck?: PolicyCheckResult;
    challenge?: X402Challenge;
  }> {
    const firstRes = await fetch(url, init);
    if (firstRes.status !== 402) {
      return { response: firstRes };
    }

    const challenge = parseX402Challenge(firstRes.headers);
    if (!challenge) {
      return { response: firstRes };
    }

    // Step 1: Read-only Soroban simulation of check_policy (no transaction submitted)
    const preSignCheck = await checkPolicyOnChain(
      agentPub,
      challenge.merchant,
      challenge.amountStroops,
      options.contractId
    );

    if (!preSignCheck.allowed && options.recordBlockedOnChain === false) {
      return { response: firstRes, preSignCheck, challenge };
    }

    // Step 2: Submit atomic guarded_spend on Stellar Testnet
    const payment = await executeGuardedSpend({
      agentSecret: options.agentSecret,
      merchant: challenge.merchant,
      amountStroops: challenge.amountStroops,
      protocol: challenge.protocol,
      requestIdHex: challenge.requestIdHex,
      contractId: options.contractId,
    });

    if (payment.outcome === "BLOCKED") {
      return { response: firstRes, payment, preSignCheck, challenge };
    }

    // Step 3: Retry merchant API with verifiable Stellar Testnet payment receipt
    const retryHeaders = new Headers(init?.headers || {});
    retryHeaders.set("X-Payment-Receipt", payment.txHash);
    retryHeaders.set("X-Payment-Request-Id", payment.requestIdHex);
    retryHeaders.set("X-Payment-Agent", agentPub);

    const paidRes = await fetch(url, { ...init, headers: retryHeaders });
    return { response: paidRes, payment, preSignCheck, challenge };
  };
}

export interface TxResult {
  txHash: string;
  ledger: number;
  explorerUrl: string;
}

function txResult(hash: string, ledger: number): TxResult {
  return { txHash: hash, ledger, explorerUrl: SENTINEL_CONFIG.explorerBaseUrl + "/tx/" + hash };
}

async function submitOperation(
  server: rpc.Server,
  signer: Keypair,
  op: xdr.Operation
): Promise<{ hash: string; ledger: number; returnValue?: xdr.ScVal }> {
  const account = await server.getAccount(signer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error("sendTransaction failed: " + JSON.stringify(sent.errorResult));
  }
  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      return { hash: sent.hash, ledger: res.ledger, returnValue: res.returnValue };
    }
    if (res.status === "FAILED") throw new Error("Transaction " + sent.hash + " failed on-chain");
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error("Timed out waiting for transaction " + sent.hash);
}

/** Fund a Testnet account through Friendbot. */
export async function fundWithFriendbot(publicKey: string): Promise<void> {
  const res = await fetch("https://friendbot.stellar.org/?addr=" + encodeURIComponent(publicKey));
  if (!res.ok && res.status !== 400) {
    throw new Error("Friendbot funding failed for " + publicKey + ": HTTP " + res.status);
  }
  const server = getRpcServer();
  for (let i = 0; i < 20; i++) {
    try {
      await server.getAccount(publicKey);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error("Account " + publicKey + " not visible on Testnet after Friendbot");
}

/** Upload WASM and deploy a new contract instance signed by deployerSecret. */
export async function deployContractFromWasm(
  deployerSecret: string,
  wasm: Uint8Array
): Promise<{ contractId: string; uploadTx: string; deployTx: string }> {
  const server = getRpcServer();
  const kp = Keypair.fromSecret(deployerSecret);
  const upload = await submitOperation(server, kp, Operation.uploadContractWasm({ wasm }));
  if (!upload.returnValue) throw new Error("Upload returned no WASM hash");
  const wasmHash = Buffer.from(scValToNative(upload.returnValue) as Uint8Array);
  const deploy = await submitOperation(
    server,
    kp,
    Operation.createCustomContract({
      address: Address.fromString(kp.publicKey()),
      wasmHash,
    })
  );
  if (!deploy.returnValue) throw new Error("Deploy returned no contract address");
  const contractId = String(scValToNative(deploy.returnValue));
  return { contractId, uploadTx: upload.hash, deployTx: deploy.hash };
}

export async function initializeVault(ownerSecret: string, tokenSac: string, contractId: string): Promise<TxResult> {
  const owner = Keypair.fromSecret(ownerSecret).publicKey();
  const { hash, ledger } = await invokeContractWrite(getRpcServer(), contractId, ownerSecret, "initialize", [
    new Address(owner).toScVal(),
    new Address(tokenSac).toScVal(),
  ]);
  return txResult(hash, ledger);
}

export async function depositToVault(fromSecret: string, amountStroops: bigint, contractId: string): Promise<TxResult> {
  const from = Keypair.fromSecret(fromSecret).publicKey();
  const { hash, ledger } = await invokeContractWrite(getRpcServer(), contractId, fromSecret, "deposit", [
    new Address(from).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" }),
  ]);
  return txResult(hash, ledger);
}

export async function createAgentSession(params: {
  ownerSecret: string;
  agent: string;
  perTxCapStroops: bigint;
  dailyCapStroops: bigint;
  ttlMs: bigint;
  allowlist: string[];
  label: string;
  contractId: string;
}): Promise<TxResult> {
  const { hash, ledger } = await invokeContractWrite(
    getRpcServer(),
    params.contractId,
    params.ownerSecret,
    "create_session",
    [
      new Address(params.agent).toScVal(),
      nativeToScVal(params.perTxCapStroops, { type: "i128" }),
      nativeToScVal(params.dailyCapStroops, { type: "i128" }),
      nativeToScVal(params.ttlMs, { type: "u64" }),
      xdr.ScVal.scvVec(params.allowlist.map((a) => new Address(a).toScVal())),
      nativeToScVal(params.label, { type: "symbol" }),
    ]
  );
  return txResult(hash, ledger);
}

export async function requestEscalationOnChain(params: {
  agentSecret: string;
  merchant: string;
  amountStroops: bigint;
  requestIdHex: string;
  ttlMs: bigint;
  contractId?: string;
}): Promise<TxResult> {
  const agent = Keypair.fromSecret(params.agentSecret).publicKey();
  const { hash, ledger } = await invokeContractWrite(
    getRpcServer(),
    params.contractId || SENTINEL_CONFIG.contractId,
    params.agentSecret,
    "request_escalation",
    [
      new Address(agent).toScVal(),
      new Address(params.merchant).toScVal(),
      nativeToScVal(params.amountStroops, { type: "i128" }),
      nativeToScVal(Buffer.from(params.requestIdHex, "hex"), { type: "bytes" }),
      nativeToScVal("x402", { type: "symbol" }),
      nativeToScVal(params.ttlMs, { type: "u64" }),
    ]
  );
  return txResult(hash, ledger);
}

export async function approveEscalationOnChain(
  ownerSecret: string,
  requestIdHex: string,
  contractId = SENTINEL_CONFIG.contractId
): Promise<TxResult> {
  const { hash, ledger } = await invokeContractWrite(getRpcServer(), contractId, ownerSecret, "approve_escalation", [
    nativeToScVal(Buffer.from(requestIdHex, "hex"), { type: "bytes" }),
  ]);
  return txResult(hash, ledger);
}

export interface ReceiptVerification {
  valid: boolean;
  reason: string;
}

/**
 * Merchant-side receipt check: the receipt tx must have succeeded and contain a
 * spend_approved event from this policy contract paying exactly merchant
 * exactly amountStroops, optionally bound to requestIdHex.
 */
export async function verifyPaymentReceipt(params: {
  txHash: string;
  merchant: string;
  amountStroops: bigint;
  requestIdHex?: string | null;
  contractId?: string;
}): Promise<ReceiptVerification> {
  const contractId = params.contractId || SENTINEL_CONFIG.contractId;
  if (!/^[0-9a-fA-F]{64}$/.test(params.txHash)) {
    return { valid: false, reason: "Receipt is not a Stellar transaction hash" };
  }
  const server = getRpcServer();
  let tx: rpc.Api.GetTransactionResponse | undefined;
  for (let i = 0; i < 10; i++) {
    tx = await server.getTransaction(params.txHash);
    if (tx.status !== "NOT_FOUND") break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!tx || tx.status !== "SUCCESS") {
    return { valid: false, reason: "Transaction not found or not successful (" + (tx?.status ?? "unknown") + ")" };
  }
  const events = tx.events?.contractEventsXdr ?? [];
  for (const op of events) {
    for (const ev of op) {
      const cid = ev.contractId ? StrKey.encodeContract(ev.contractId.toXDR()) : null;
      if (cid !== contractId) continue;
      const v0 = ev.body.v0;
      const topics = v0.topics.map((t) => scValToNative(t));
      if (topics[0] !== "spend_approved") continue;
      if (topics[2] !== params.merchant) continue;
      const data = scValToNative(v0.data) as { amount?: bigint; request_id?: Uint8Array | Buffer };
      if (BigInt(data.amount ?? -1) !== params.amountStroops) continue;
      if (params.requestIdHex) {
        const rid = data.request_id ? Buffer.from(data.request_id).toString("hex") : "";
        if (rid !== params.requestIdHex.toLowerCase()) continue;
      }
      return { valid: true, reason: "spend_approved event matches merchant, amount and request id" };
    }
  }
  return { valid: false, reason: "No matching spend_approved event from the policy contract" };
}
