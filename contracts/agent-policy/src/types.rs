use soroban_sdk::{contracterror, contracttype, Address, BytesN, Symbol, Vec};

pub const ROLLING_EPOCH_MS: u64 = 86_400_000; // 24 hours in milliseconds
pub const DEFAULT_ESCALATION_TTL_MS: u64 = 60_000; // 60 seconds in milliseconds
pub const MAX_ESCALATION_TTL_MS: u64 = ROLLING_EPOCH_MS;
pub const MAX_ALLOWLIST_SIZE: u32 = 64;
pub const MAX_AGENTS: u32 = 100;

// Soroban TTL parameters (~5s per ledger: 17,280 ≈ 1 day, 518,400 ≈ 30 days)
pub const INSTANCE_LIFETIME_THRESHOLD: u32 = 17_280;
pub const INSTANCE_BUMP_AMOUNT: u32 = 518_400;
pub const PERSISTENT_LIFETIME_THRESHOLD: u32 = 17_280;
pub const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FirewallError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidAmount = 3,
    InvalidPolicy = 4,
    SessionNotFound = 5,
    GlobalFrozen = 6,
    AgentFrozen = 7,
    SessionExpired = 8,
    MerchantNotAllowlisted = 9,
    PerTxCapExceeded = 10,
    DailyCapExceeded = 11,
    DuplicateRequest = 12,
    InsufficientVaultBalance = 13,
    EscalationNotFound = 14,
    EscalationExpired = 15,
    EscalationAlreadySettled = 16,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultConfig {
    pub owner: Address,
    pub token: Address,
    pub global_frozen: bool,
    pub created_at_ms: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentSession {
    pub agent: Address,
    pub label: Symbol,
    pub per_tx_cap: i128,
    pub daily_cap: i128,
    pub spent_in_epoch: i128,
    pub epoch_start_ms: u64,
    pub created_at_ms: u64,
    pub expires_at_ms: u64,
    pub frozen: bool,
    pub allowlist: Vec<Address>,
    pub tx_count: u64,
    pub blocked_count: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendReceipt {
    pub agent: Address,
    pub merchant: Address,
    pub amount: i128,
    pub request_id: BytesN<32>,
    pub protocol: Symbol,
    pub settled_at_ms: u64,
    pub remaining_daily_cap: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum SpendOutcome {
    Approved(SpendReceipt),
    Blocked(u32),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyDecision {
    pub allowed: bool,
    pub reason_code: u32,
    pub remaining_daily_cap: i128,
    pub ttl_remaining_ms: u64,
    pub requires_escalation: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscalatedPayment {
    pub request_id: BytesN<32>,
    pub agent: Address,
    pub merchant: Address,
    pub amount: i128,
    pub protocol: Symbol,
    pub created_at_ms: u64,
    pub expires_at_ms: u64,
    pub settled: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FirewallStats {
    pub total_approved_txs: u64,
    pub total_blocked_txs: u64,
    pub total_escalations_approved: u64,
    pub total_volume_settled: i128,
    pub active_sessions: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    Stats,
    AgentList,
    Session(Address),
    ProcessedReq(BytesN<32>),
    Escalation(BytesN<32>),
}
