use soroban_sdk::{contractevent, Address, BytesN, Symbol};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SessionCreated {
    #[topic]
    pub agent: Address,
    pub label: Symbol,
    pub per_tx_cap: i128,
    pub daily_cap: i128,
    pub expires_at_ms: u64,
    pub allowlist_count: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowlistUpdated {
    #[topic]
    pub agent: Address,
    #[topic]
    pub merchant: Address,
    pub allowed: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendApproved {
    #[topic]
    pub agent: Address,
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub protocol: Symbol,
    pub request_id: BytesN<32>,
    pub remaining_daily_cap: i128,
    pub timestamp_ms: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendBlocked {
    #[topic]
    pub agent: Address,
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub protocol: Symbol,
    pub request_id: BytesN<32>,
    pub reason_code: u32,
    pub timestamp_ms: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscalationCreated {
    #[topic]
    pub agent: Address,
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub request_id: BytesN<32>,
    pub expires_at_ms: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscalationApproved {
    #[topic]
    pub agent: Address,
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub request_id: BytesN<32>,
    pub timestamp_ms: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentFrozen {
    #[topic]
    pub agent: Address,
    pub reason: Symbol,
    pub timestamp_ms: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentUnfrozen {
    #[topic]
    pub agent: Address,
    pub timestamp_ms: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GlobalFreezeToggled {
    pub frozen: bool,
    pub timestamp_ms: u64,
}
