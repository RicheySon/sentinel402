#![no_std]

mod events;
mod types;

#[cfg(test)]
mod test;

use events::{
    AgentFrozen, AgentUnfrozen, AllowlistUpdated, EscalationApproved, EscalationCreated,
    GlobalFreezeToggled, SessionCreated, SpendApproved, SpendBlocked,
};
use soroban_sdk::{contract, contractimpl, token, Address, BytesN, Env, Symbol, Vec};
pub use types::{
    AgentSession, DataKey, EscalatedPayment, FirewallError, FirewallStats, PolicyDecision,
    SpendOutcome, SpendReceipt, VaultConfig, DEFAULT_ESCALATION_TTL_MS, INSTANCE_BUMP_AMOUNT,
    INSTANCE_LIFETIME_THRESHOLD, MAX_AGENTS, MAX_ALLOWLIST_SIZE, MAX_ESCALATION_TTL_MS,
    PERSISTENT_BUMP_AMOUNT, PERSISTENT_LIFETIME_THRESHOLD, ROLLING_EPOCH_MS,
};

#[contract]
pub struct AgentPolicySmartAccount;

impl AgentPolicySmartAccount {
    fn now_ms(env: &Env) -> u64 {
        env.ledger().timestamp().saturating_mul(1000)
    }

    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_LIFETIME_THRESHOLD, INSTANCE_BUMP_AMOUNT);
    }

    fn bump_persistent(env: &Env, key: &DataKey) {
        env.storage().persistent().extend_ttl(
            key,
            PERSISTENT_LIFETIME_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
    }

    fn load_config(env: &Env) -> Result<VaultConfig, FirewallError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(FirewallError::NotInitialized)
    }

    fn load_stats(env: &Env) -> FirewallStats {
        env.storage()
            .instance()
            .get(&DataKey::Stats)
            .unwrap_or(FirewallStats {
                total_approved_txs: 0,
                total_blocked_txs: 0,
                total_escalations_approved: 0,
                total_volume_settled: 0,
                active_sessions: 0,
            })
    }

    fn save_stats(env: &Env, stats: &FirewallStats) {
        env.storage().instance().set(&DataKey::Stats, stats);
    }

    fn load_session(env: &Env, agent: &Address) -> Result<AgentSession, FirewallError> {
        env.storage()
            .persistent()
            .get(&DataKey::Session(agent.clone()))
            .ok_or(FirewallError::SessionNotFound)
    }

    fn save_session(env: &Env, session: &AgentSession) {
        let key = DataKey::Session(session.agent.clone());
        env.storage().persistent().set(&key, session);
        Self::bump_persistent(env, &key);
    }

    fn mark_request_processed(env: &Env, request_id: &BytesN<32>) {
        let key = DataKey::ProcessedReq(request_id.clone());
        env.storage().persistent().set(&key, &true);
        Self::bump_persistent(env, &key);
    }

    fn is_allowlisted(allowlist: &Vec<Address>, merchant: &Address) -> bool {
        for addr in allowlist.iter() {
            if addr == *merchant {
                return true;
            }
        }
        false
    }

    fn deduplicate_allowlist(env: &Env, allowlist: &Vec<Address>) -> Result<Vec<Address>, FirewallError> {
        let mut deduped: Vec<Address> = Vec::new(env);
        let contract_addr = env.current_contract_address();
        for addr in allowlist.iter() {
            if addr == contract_addr {
                return Err(FirewallError::InvalidPolicy);
            }
            if !Self::is_allowlisted(&deduped, &addr) {
                if deduped.len() >= MAX_ALLOWLIST_SIZE {
                    return Err(FirewallError::InvalidPolicy);
                }
                deduped.push_back(addr);
            }
        }
        Ok(deduped)
    }

    fn effective_spent(session: &AgentSession, now_ms: u64) -> (i128, u64) {
        if now_ms >= session.epoch_start_ms.saturating_add(ROLLING_EPOCH_MS) {
            (0, now_ms)
        } else {
            (session.spent_in_epoch, session.epoch_start_ms)
        }
    }

    fn evaluate_policy(
        env: &Env,
        config: &VaultConfig,
        session: &AgentSession,
        merchant: &Address,
        amount: i128,
        now_ms: u64,
    ) -> Result<i128, FirewallError> {
        if amount <= 0 {
            return Err(FirewallError::InvalidAmount);
        }
        if *merchant == env.current_contract_address() {
            return Err(FirewallError::InvalidPolicy);
        }
        if config.global_frozen {
            return Err(FirewallError::GlobalFrozen);
        }
        if session.frozen {
            return Err(FirewallError::AgentFrozen);
        }
        if now_ms >= session.expires_at_ms {
            return Err(FirewallError::SessionExpired);
        }
        if !Self::is_allowlisted(&session.allowlist, merchant) {
            return Err(FirewallError::MerchantNotAllowlisted);
        }
        let (spent, _) = Self::effective_spent(session, now_ms);
        if amount > session.per_tx_cap {
            return Err(FirewallError::PerTxCapExceeded);
        }
        let new_spent = spent
            .checked_add(amount)
            .ok_or(FirewallError::DailyCapExceeded)?;
        if new_spent > session.daily_cap {
            return Err(FirewallError::DailyCapExceeded);
        }
        let token_client = token::Client::new(env, &config.token);
        let balance = token_client.balance(&env.current_contract_address());
        if balance < amount {
            return Err(FirewallError::InsufficientVaultBalance);
        }
        Ok(session.daily_cap - new_spent)
    }
}

#[contractimpl]
impl AgentPolicySmartAccount {
    /// Initialize the Sentinel402 Policy Smart Account vault with an owner and SAC token.
    pub fn initialize(env: Env, owner: Address, token: Address) -> Result<(), FirewallError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(FirewallError::AlreadyInitialized);
        }
        owner.require_auth();

        let config = VaultConfig {
            owner,
            token,
            global_frozen: false,
            created_at_ms: Self::now_ms(&env),
        };
        env.storage().instance().set(&DataKey::Config, &config);
        Self::save_stats(
            &env,
            &FirewallStats {
                total_approved_txs: 0,
                total_blocked_txs: 0,
                total_escalations_approved: 0,
                total_volume_settled: 0,
                active_sessions: 0,
            },
        );
        let agents: Vec<Address> = Vec::new(&env);
        env.storage().instance().set(&DataKey::AgentList, &agents);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Deposit SAC tokens into the smart-account treasury vault.
    pub fn deposit(env: Env, from: Address, amount: i128) -> Result<i128, FirewallError> {
        if amount <= 0 {
            return Err(FirewallError::InvalidAmount);
        }
        from.require_auth();
        let config = Self::load_config(&env)?;
        Self::bump_instance(&env);
        let token_client = token::Client::new(&env, &config.token);
        let contract_addr = env.current_contract_address();
        token_client.transfer(&from, &contract_addr, &amount);
        Ok(token_client.balance(&contract_addr))
    }

    /// Owner-only withdrawal from the smart-account treasury vault.
    pub fn withdraw(env: Env, to: Address, amount: i128) -> Result<i128, FirewallError> {
        if amount <= 0 {
            return Err(FirewallError::InvalidAmount);
        }
        let config = Self::load_config(&env)?;
        config.owner.require_auth();
        let contract_addr = env.current_contract_address();
        if to == contract_addr {
            return Err(FirewallError::InvalidPolicy);
        }
        Self::bump_instance(&env);
        let token_client = token::Client::new(&env, &config.token);
        if token_client.balance(&contract_addr) < amount {
            return Err(FirewallError::InsufficientVaultBalance);
        }
        token_client.transfer(&contract_addr, &to, &amount);
        Ok(token_client.balance(&contract_addr))
    }

    /// Register a scoped AI agent session key with hard on-chain spend caps, allowlist, and ms TTL.
    pub fn create_session(
        env: Env,
        agent: Address,
        per_tx_cap: i128,
        daily_cap: i128,
        ttl_ms: u64,
        allowlist: Vec<Address>,
        label: Symbol,
    ) -> Result<AgentSession, FirewallError> {
        let config = Self::load_config(&env)?;
        config.owner.require_auth();

        if per_tx_cap <= 0 || daily_cap <= 0 || per_tx_cap > daily_cap || ttl_ms == 0 {
            return Err(FirewallError::InvalidPolicy);
        }
        if agent == env.current_contract_address() {
            return Err(FirewallError::InvalidPolicy);
        }

        let clean_allowlist = Self::deduplicate_allowlist(&env, &allowlist)?;

        let now_ms = Self::now_ms(&env);
        let expires_at_ms = now_ms
            .checked_add(ttl_ms)
            .ok_or(FirewallError::InvalidPolicy)?;

        let existed = env
            .storage()
            .persistent()
            .has(&DataKey::Session(agent.clone()));

        if !existed {
            let mut agents: Vec<Address> = env
                .storage()
                .instance()
                .get(&DataKey::AgentList)
                .unwrap_or_else(|| Vec::new(&env));
            if agents.len() >= MAX_AGENTS {
                return Err(FirewallError::InvalidPolicy);
            }
            agents.push_back(agent.clone());
            env.storage().instance().set(&DataKey::AgentList, &agents);

            let mut stats = Self::load_stats(&env);
            stats.active_sessions = stats.active_sessions.saturating_add(1);
            Self::save_stats(&env, &stats);
        }

        let session = AgentSession {
            agent: agent.clone(),
            label: label.clone(),
            per_tx_cap,
            daily_cap,
            spent_in_epoch: 0,
            epoch_start_ms: now_ms,
            created_at_ms: now_ms,
            expires_at_ms,
            frozen: false,
            allowlist: clean_allowlist.clone(),
            tx_count: 0,
            blocked_count: 0,
        };
        Self::save_session(&env, &session);
        Self::bump_instance(&env);

        SessionCreated {
            agent,
            label,
            per_tx_cap,
            daily_cap,
            expires_at_ms: session.expires_at_ms,
            allowlist_count: clean_allowlist.len(),
        }
        .publish(&env);

        Ok(session)
    }

    /// Add or remove a merchant address from an agent session's allowlist.
    pub fn update_allowlist(
        env: Env,
        agent: Address,
        merchant: Address,
        allowed: bool,
    ) -> Result<AgentSession, FirewallError> {
        let config = Self::load_config(&env)?;
        config.owner.require_auth();

        if allowed && merchant == env.current_contract_address() {
            return Err(FirewallError::InvalidPolicy);
        }

        let mut session = Self::load_session(&env, &agent)?;
        let mut updated: Vec<Address> = Vec::new(&env);
        let mut found = false;

        for addr in session.allowlist.iter() {
            if addr == merchant {
                found = true;
                if allowed {
                    updated.push_back(addr);
                }
            } else {
                updated.push_back(addr);
            }
        }
        if allowed && !found {
            if updated.len() >= MAX_ALLOWLIST_SIZE {
                return Err(FirewallError::InvalidPolicy);
            }
            updated.push_back(merchant.clone());
        }

        session.allowlist = updated;
        Self::save_session(&env, &session);
        Self::bump_instance(&env);

        AllowlistUpdated {
            agent,
            merchant,
            allowed,
        }
        .publish(&env);

        Ok(session)
    }

    /// Instant owner kill-switch: immediately freezes an agent session on-chain.
    pub fn freeze_agent(
        env: Env,
        agent: Address,
        reason: Symbol,
    ) -> Result<AgentSession, FirewallError> {
        let config = Self::load_config(&env)?;
        config.owner.require_auth();

        let mut session = Self::load_session(&env, &agent)?;
        session.frozen = true;
        Self::save_session(&env, &session);
        Self::bump_instance(&env);

        AgentFrozen {
            agent,
            reason,
            timestamp_ms: Self::now_ms(&env),
        }
        .publish(&env);

        Ok(session)
    }

    /// Owner unfreezes a previously frozen agent session.
    pub fn unfreeze_agent(env: Env, agent: Address) -> Result<AgentSession, FirewallError> {
        let config = Self::load_config(&env)?;
        config.owner.require_auth();

        let mut session = Self::load_session(&env, &agent)?;
        session.frozen = false;
        Self::save_session(&env, &session);
        Self::bump_instance(&env);

        AgentUnfrozen {
            agent,
            timestamp_ms: Self::now_ms(&env),
        }
        .publish(&env);

        Ok(session)
    }

    /// Emergency global circuit-breaker that freezes or unfreezes all agent spending.
    pub fn set_global_freeze(env: Env, frozen: bool) -> Result<VaultConfig, FirewallError> {
        let mut config = Self::load_config(&env)?;
        config.owner.require_auth();
        config.global_frozen = frozen;
        env.storage().instance().set(&DataKey::Config, &config);
        Self::bump_instance(&env);

        GlobalFreezeToggled {
            frozen,
            timestamp_ms: Self::now_ms(&env),
        }
        .publish(&env);

        Ok(config)
    }

    /// Read-only policy dry-run for client-side pre-payment policy screening.
    pub fn check_policy(
        env: Env,
        agent: Address,
        merchant: Address,
        amount: i128,
    ) -> Result<PolicyDecision, FirewallError> {
        let config = Self::load_config(&env)?;
        let session = Self::load_session(&env, &agent)?;
        let now_ms = Self::now_ms(&env);
        let (spent, _) = Self::effective_spent(&session, now_ms);
        let remaining_daily = session.daily_cap.saturating_sub(spent);
        let ttl_remaining = session.expires_at_ms.saturating_sub(now_ms);

        match Self::evaluate_policy(&env, &config, &session, &merchant, amount, now_ms) {
            Ok(rem) => Ok(PolicyDecision {
                allowed: true,
                reason_code: 0,
                remaining_daily_cap: rem,
                ttl_remaining_ms: ttl_remaining,
                requires_escalation: false,
            }),
            Err(err) => {
                let within_daily = spent
                    .checked_add(amount)
                    .map(|v| v <= session.daily_cap)
                    .unwrap_or(false);
                let requires_escalation = err == FirewallError::PerTxCapExceeded && within_daily;
                Ok(PolicyDecision {
                    allowed: false,
                    reason_code: err as u32,
                    remaining_daily_cap: remaining_daily,
                    ttl_remaining_ms: ttl_remaining,
                    requires_escalation,
                })
            }
        }
    }

    /// Strict agent spend execution: hard-reverts with typed FirewallError on any policy violation.
    pub fn execute_agent_payment(
        env: Env,
        agent: Address,
        merchant: Address,
        amount: i128,
        request_id: BytesN<32>,
        protocol: Symbol,
    ) -> Result<SpendReceipt, FirewallError> {
        agent.require_auth();
        let config = Self::load_config(&env)?;
        if env
            .storage()
            .persistent()
            .has(&DataKey::ProcessedReq(request_id.clone()))
        {
            return Err(FirewallError::DuplicateRequest);
        }

        let mut session = Self::load_session(&env, &agent)?;
        let now_ms = Self::now_ms(&env);
        let remaining_daily =
            Self::evaluate_policy(&env, &config, &session, &merchant, amount, now_ms)?;

        // Checks-Effects-Interactions: commit all state mutations before external token transfer.
        let (spent, epoch_start) = Self::effective_spent(&session, now_ms);
        session.spent_in_epoch = spent
            .checked_add(amount)
            .ok_or(FirewallError::DailyCapExceeded)?;
        session.epoch_start_ms = epoch_start;
        session.tx_count = session.tx_count.saturating_add(1);
        Self::save_session(&env, &session);
        Self::mark_request_processed(&env, &request_id);

        let mut stats = Self::load_stats(&env);
        stats.total_approved_txs = stats.total_approved_txs.saturating_add(1);
        stats.total_volume_settled = stats.total_volume_settled.saturating_add(amount);
        Self::save_stats(&env, &stats);
        Self::bump_instance(&env);

        let token_client = token::Client::new(&env, &config.token);
        token_client.transfer(&env.current_contract_address(), &merchant, &amount);

        SpendApproved {
            agent: agent.clone(),
            merchant: merchant.clone(),
            amount,
            protocol: protocol.clone(),
            request_id: request_id.clone(),
            remaining_daily_cap: remaining_daily,
            timestamp_ms: now_ms,
        }
        .publish(&env);

        Ok(SpendReceipt {
            agent,
            merchant,
            amount,
            request_id,
            protocol,
            settled_at_ms: now_ms,
            remaining_daily_cap: remaining_daily,
        })
    }

    /// Guarded spend with on-chain audit telemetry:
    /// Transfers tokens ONLY if all policy rules pass; on violation, transfers 0 tokens,
    /// increments blocked_count, and emits a verifiable SpendBlocked Soroban event.
    pub fn guarded_spend(
        env: Env,
        agent: Address,
        merchant: Address,
        amount: i128,
        request_id: BytesN<32>,
        protocol: Symbol,
    ) -> Result<SpendOutcome, FirewallError> {
        agent.require_auth();
        let config = Self::load_config(&env)?;
        if env
            .storage()
            .persistent()
            .has(&DataKey::ProcessedReq(request_id.clone()))
        {
            return Err(FirewallError::DuplicateRequest);
        }

        let mut session = Self::load_session(&env, &agent)?;
        let now_ms = Self::now_ms(&env);

        match Self::evaluate_policy(&env, &config, &session, &merchant, amount, now_ms) {
            Ok(remaining_daily) => {
                // Checks-Effects-Interactions: commit state before token transfer.
                let (spent, epoch_start) = Self::effective_spent(&session, now_ms);
                session.spent_in_epoch = spent
                    .checked_add(amount)
                    .ok_or(FirewallError::DailyCapExceeded)?;
                session.epoch_start_ms = epoch_start;
                session.tx_count = session.tx_count.saturating_add(1);
                Self::save_session(&env, &session);
                Self::mark_request_processed(&env, &request_id);

                let mut stats = Self::load_stats(&env);
                stats.total_approved_txs = stats.total_approved_txs.saturating_add(1);
                stats.total_volume_settled = stats.total_volume_settled.saturating_add(amount);
                Self::save_stats(&env, &stats);
                Self::bump_instance(&env);

                let token_client = token::Client::new(&env, &config.token);
                token_client.transfer(&env.current_contract_address(), &merchant, &amount);

                SpendApproved {
                    agent: agent.clone(),
                    merchant: merchant.clone(),
                    amount,
                    protocol: protocol.clone(),
                    request_id: request_id.clone(),
                    remaining_daily_cap: remaining_daily,
                    timestamp_ms: now_ms,
                }
                .publish(&env);

                Ok(SpendOutcome::Approved(SpendReceipt {
                    agent,
                    merchant,
                    amount,
                    request_id,
                    protocol,
                    settled_at_ms: now_ms,
                    remaining_daily_cap: remaining_daily,
                }))
            }
            Err(err) => {
                let reason_code = err as u32;
                session.blocked_count = session.blocked_count.saturating_add(1);
                Self::save_session(&env, &session);

                let mut stats = Self::load_stats(&env);
                stats.total_blocked_txs = stats.total_blocked_txs.saturating_add(1);
                Self::save_stats(&env, &stats);
                Self::bump_instance(&env);

                SpendBlocked {
                    agent,
                    merchant,
                    amount,
                    protocol,
                    request_id,
                    reason_code,
                    timestamp_ms: now_ms,
                }
                .publish(&env);

                Ok(SpendOutcome::Blocked(reason_code))
            }
        }
    }

    /// Create a short-lived human escalation request for an above-per-tx-cap allowlisted payment.
    pub fn request_escalation(
        env: Env,
        agent: Address,
        merchant: Address,
        amount: i128,
        request_id: BytesN<32>,
        protocol: Symbol,
        escalation_ttl_ms: u64,
    ) -> Result<EscalatedPayment, FirewallError> {
        agent.require_auth();
        let config = Self::load_config(&env)?;
        if amount <= 0 {
            return Err(FirewallError::InvalidAmount);
        }
        if merchant == env.current_contract_address() {
            return Err(FirewallError::InvalidPolicy);
        }
        if config.global_frozen {
            return Err(FirewallError::GlobalFrozen);
        }
        // Prevent request_id reuse or overwriting an existing pending/settled escalation.
        if env
            .storage()
            .persistent()
            .has(&DataKey::ProcessedReq(request_id.clone()))
            || env
                .storage()
                .persistent()
                .has(&DataKey::Escalation(request_id.clone()))
        {
            return Err(FirewallError::DuplicateRequest);
        }

        let session = Self::load_session(&env, &agent)?;
        let now_ms = Self::now_ms(&env);
        if session.frozen {
            return Err(FirewallError::AgentFrozen);
        }
        if now_ms >= session.expires_at_ms {
            return Err(FirewallError::SessionExpired);
        }
        if !Self::is_allowlisted(&session.allowlist, &merchant) {
            return Err(FirewallError::MerchantNotAllowlisted);
        }

        let (spent, _) = Self::effective_spent(&session, now_ms);
        let projected = spent
            .checked_add(amount)
            .ok_or(FirewallError::DailyCapExceeded)?;
        if projected > session.daily_cap {
            return Err(FirewallError::DailyCapExceeded);
        }

        let ttl = if escalation_ttl_ms == 0 {
            DEFAULT_ESCALATION_TTL_MS
        } else {
            escalation_ttl_ms
        };
        if ttl > MAX_ESCALATION_TTL_MS {
            return Err(FirewallError::InvalidPolicy);
        }
        let expires_at_ms = now_ms
            .checked_add(ttl)
            .ok_or(FirewallError::InvalidPolicy)?;

        let esc = EscalatedPayment {
            request_id: request_id.clone(),
            agent: agent.clone(),
            merchant: merchant.clone(),
            amount,
            protocol,
            created_at_ms: now_ms,
            expires_at_ms,
            settled: false,
        };
        let esc_key = DataKey::Escalation(request_id.clone());
        env.storage().persistent().set(&esc_key, &esc);
        Self::bump_persistent(&env, &esc_key);
        Self::bump_instance(&env);

        EscalationCreated {
            agent,
            merchant,
            amount,
            request_id,
            expires_at_ms: esc.expires_at_ms,
        }
        .publish(&env);

        Ok(esc)
    }

    /// Owner approves a pending escalation bound to exact merchant + amount + ms expiry.
    pub fn approve_escalation(
        env: Env,
        request_id: BytesN<32>,
    ) -> Result<SpendReceipt, FirewallError> {
        let config = Self::load_config(&env)?;
        config.owner.require_auth();

        let esc_key = DataKey::Escalation(request_id.clone());
        let mut esc: EscalatedPayment = env
            .storage()
            .persistent()
            .get(&esc_key)
            .ok_or(FirewallError::EscalationNotFound)?;

        if esc.settled {
            return Err(FirewallError::EscalationAlreadySettled);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::ProcessedReq(request_id.clone()))
        {
            return Err(FirewallError::DuplicateRequest);
        }

        let now_ms = Self::now_ms(&env);
        if now_ms >= esc.expires_at_ms {
            return Err(FirewallError::EscalationExpired);
        }
        if config.global_frozen {
            return Err(FirewallError::GlobalFrozen);
        }

        let mut session = Self::load_session(&env, &esc.agent)?;
        if session.frozen {
            return Err(FirewallError::AgentFrozen);
        }
        if now_ms >= session.expires_at_ms {
            return Err(FirewallError::SessionExpired);
        }
        if !Self::is_allowlisted(&session.allowlist, &esc.merchant) {
            return Err(FirewallError::MerchantNotAllowlisted);
        }

        let (spent, epoch_start) = Self::effective_spent(&session, now_ms);
        let new_spent = spent
            .checked_add(esc.amount)
            .ok_or(FirewallError::DailyCapExceeded)?;
        if new_spent > session.daily_cap {
            return Err(FirewallError::DailyCapExceeded);
        }

        let token_client = token::Client::new(&env, &config.token);
        let contract_addr = env.current_contract_address();
        if token_client.balance(&contract_addr) < esc.amount {
            return Err(FirewallError::InsufficientVaultBalance);
        }

        // Checks-Effects-Interactions: update all state before transferring tokens.
        session.spent_in_epoch = new_spent;
        session.epoch_start_ms = epoch_start;
        session.tx_count = session.tx_count.saturating_add(1);
        Self::save_session(&env, &session);

        esc.settled = true;
        env.storage().persistent().set(&esc_key, &esc);
        Self::bump_persistent(&env, &esc_key);
        Self::mark_request_processed(&env, &request_id);

        let mut stats = Self::load_stats(&env);
        stats.total_approved_txs = stats.total_approved_txs.saturating_add(1);
        stats.total_escalations_approved = stats.total_escalations_approved.saturating_add(1);
        stats.total_volume_settled = stats.total_volume_settled.saturating_add(esc.amount);
        Self::save_stats(&env, &stats);
        Self::bump_instance(&env);

        token_client.transfer(&contract_addr, &esc.merchant, &esc.amount);

        let remaining_daily = session.daily_cap - new_spent;

        EscalationApproved {
            agent: esc.agent.clone(),
            merchant: esc.merchant.clone(),
            amount: esc.amount,
            request_id: request_id.clone(),
            timestamp_ms: now_ms,
        }
        .publish(&env);

        SpendApproved {
            agent: esc.agent.clone(),
            merchant: esc.merchant.clone(),
            amount: esc.amount,
            protocol: esc.protocol.clone(),
            request_id: request_id.clone(),
            remaining_daily_cap: remaining_daily,
            timestamp_ms: now_ms,
        }
        .publish(&env);

        Ok(SpendReceipt {
            agent: esc.agent,
            merchant: esc.merchant,
            amount: esc.amount,
            request_id,
            protocol: esc.protocol,
            settled_at_ms: now_ms,
            remaining_daily_cap: remaining_daily,
        })
    }

    // ---- Read-only views ----

    pub fn get_config(env: Env) -> Result<VaultConfig, FirewallError> {
        Self::load_config(&env)
    }

    pub fn get_session(env: Env, agent: Address) -> Result<AgentSession, FirewallError> {
        Self::load_session(&env, &agent)
    }

    pub fn get_stats(env: Env) -> FirewallStats {
        Self::load_stats(&env)
    }

    pub fn get_escalation(env: Env, request_id: BytesN<32>) -> Result<EscalatedPayment, FirewallError> {
        env.storage()
            .persistent()
            .get(&DataKey::Escalation(request_id))
            .ok_or(FirewallError::EscalationNotFound)
    }

    pub fn list_agents(env: Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::AgentList)
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn vault_balance(env: Env) -> Result<i128, FirewallError> {
        let config = Self::load_config(&env)?;
        let token_client = token::Client::new(&env, &config.token);
        Ok(token_client.balance(&env.current_contract_address()))
    }

    pub fn is_request_processed(env: Env, request_id: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::ProcessedReq(request_id))
    }
}
