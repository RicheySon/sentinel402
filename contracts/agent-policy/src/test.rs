#![cfg(test)]

use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, BytesN, Env, Vec,
};

fn setup_env() -> (
    Env,
    AgentPolicySmartAccountClient<'static>,
    Address,
    Address,
    Address,
    Address,
    TokenClient<'static>,
) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_766_000_000); // Dec 2026 epoch

    let token_admin = Address::generate(&env);
    let token_contract = env.register_stellar_asset_contract_v2(token_admin.clone());
    let token_id = token_contract.address();
    let token_admin_client = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let merchant_ok = Address::generate(&env);
    let merchant_rogue = Address::generate(&env);

    token_admin_client.mint(&owner, &100_000_0000000); // 100,000 units (7 decimals)

    let contract_id = env.register(AgentPolicySmartAccount, ());
    let client = AgentPolicySmartAccountClient::new(&env, &contract_id);

    client.initialize(&owner, &token_id);
    client.deposit(&owner, &50_000_0000000); // 50,000 units in vault

    let mut allowlist = Vec::new(&env);
    allowlist.push_back(merchant_ok.clone());

    client.create_session(
        &agent,
        &10_0000000,   // per_tx_cap: 10 units
        &25_0000000,   // daily_cap: 25 units
        &3_600_000,    // ttl_ms: 1 hour (3,600,000 ms)
        &allowlist,
        &symbol_short!("x402bot"),
    );

    (env, client, owner, agent, merchant_ok, merchant_rogue, token_client)
}

fn req_id(env: &Env, seed: u8) -> BytesN<32> {
    let mut bytes = [0u8; 32];
    bytes[0] = seed;
    bytes[31] = seed.wrapping_mul(7);
    BytesN::from_array(env, &bytes)
}

#[test]
fn test_valid_spend_under_cap() {
    let (env, client, _owner, agent, merchant_ok, _rogue, token) = setup_env();

    let decision = client.check_policy(&agent, &merchant_ok, &5_0000000);
    assert!(decision.allowed);
    assert_eq!(decision.reason_code, 0);
    assert_eq!(decision.remaining_daily_cap, 20_0000000);

    let receipt = client.execute_agent_payment(
        &agent,
        &merchant_ok,
        &5_0000000,
        &req_id(&env, 1),
        &symbol_short!("x402"),
    );
    assert_eq!(receipt.amount, 5_0000000);
    assert_eq!(receipt.remaining_daily_cap, 20_0000000);
    assert_eq!(token.balance(&merchant_ok), 5_0000000);

    let stats = client.get_stats();
    assert_eq!(stats.total_approved_txs, 1);
    assert_eq!(stats.total_blocked_txs, 0);
    assert_eq!(stats.total_volume_settled, 5_0000000);
}

#[test]
fn test_per_tx_cap_exceeded_rejected() {
    let (env, client, _owner, agent, merchant_ok, _rogue, token) = setup_env();

    let res = client.try_execute_agent_payment(
        &agent,
        &merchant_ok,
        &12_0000000, // exceeds 10 unit per_tx_cap
        &req_id(&env, 2),
        &symbol_short!("x402"),
    );
    assert_eq!(res, Err(Ok(FirewallError::PerTxCapExceeded)));
    assert_eq!(token.balance(&merchant_ok), 0);

    // Guarded spend logs telemetry on-chain and transfers 0 tokens
    let outcome = client.guarded_spend(
        &agent,
        &merchant_ok,
        &12_0000000,
        &req_id(&env, 3),
        &symbol_short!("x402"),
    );
    assert_eq!(outcome, SpendOutcome::Blocked(FirewallError::PerTxCapExceeded as u32));
    assert_eq!(token.balance(&merchant_ok), 0);
    assert_eq!(client.get_stats().total_blocked_txs, 1);
}

#[test]
fn test_unallowlisted_merchant_blocked_and_allowlist_update() {
    let (env, client, _owner, agent, _merchant_ok, rogue, token) = setup_env();

    let res = client.try_execute_agent_payment(
        &agent,
        &rogue,
        &1_0000000,
        &req_id(&env, 4),
        &symbol_short!("mpp"),
    );
    assert_eq!(res, Err(Ok(FirewallError::MerchantNotAllowlisted)));

    let outcome = client.guarded_spend(
        &agent,
        &rogue,
        &1_0000000,
        &req_id(&env, 5),
        &symbol_short!("mpp"),
    );
    assert_eq!(
        outcome,
        SpendOutcome::Blocked(FirewallError::MerchantNotAllowlisted as u32)
    );
    assert_eq!(token.balance(&rogue), 0);

    // Owner allowlists merchant -> now succeeds
    client.update_allowlist(&agent, &rogue, &true);
    let receipt = client.execute_agent_payment(
        &agent,
        &rogue,
        &1_0000000,
        &req_id(&env, 6),
        &symbol_short!("mpp"),
    );
    assert_eq!(receipt.amount, 1_0000000);
    assert_eq!(token.balance(&rogue), 1_0000000);
}

#[test]
fn test_session_ms_ttl_expiration() {
    let (env, client, _owner, agent, merchant_ok, _rogue, _token) = setup_env();

    // Advance ledger by 3601 seconds (3,601,000 ms > 3,600,000 ms TTL)
    env.ledger().set_timestamp(1_766_000_000 + 3601);

    let res = client.try_execute_agent_payment(
        &agent,
        &merchant_ok,
        &1_0000000,
        &req_id(&env, 7),
        &symbol_short!("x402"),
    );
    assert_eq!(res, Err(Ok(FirewallError::SessionExpired)));

    let outcome = client.guarded_spend(
        &agent,
        &merchant_ok,
        &1_0000000,
        &req_id(&env, 8),
        &symbol_short!("x402"),
    );
    assert_eq!(
        outcome,
        SpendOutcome::Blocked(FirewallError::SessionExpired as u32)
    );
}

#[test]
fn test_kill_switch_freeze_and_unfreeze() {
    let (env, client, _owner, agent, merchant_ok, _rogue, token) = setup_env();

    // Freeze agent
    let frozen_session = client.freeze_agent(&agent, &symbol_short!("anomaly"));
    assert!(frozen_session.frozen);

    let res = client.try_execute_agent_payment(
        &agent,
        &merchant_ok,
        &1_0000000,
        &req_id(&env, 9),
        &symbol_short!("x402"),
    );
    assert_eq!(res, Err(Ok(FirewallError::AgentFrozen)));
    assert_eq!(token.balance(&merchant_ok), 0);

    // Unfreeze agent -> succeeds
    let unfrozen = client.unfreeze_agent(&agent);
    assert!(!unfrozen.frozen);

    client.execute_agent_payment(
        &agent,
        &merchant_ok,
        &2_0000000,
        &req_id(&env, 10),
        &symbol_short!("x402"),
    );
    assert_eq!(token.balance(&merchant_ok), 2_0000000);

    // Global freeze blocks everyone
    client.set_global_freeze(&true);
    let global_res = client.try_execute_agent_payment(
        &agent,
        &merchant_ok,
        &1_0000000,
        &req_id(&env, 11),
        &symbol_short!("x402"),
    );
    assert_eq!(global_res, Err(Ok(FirewallError::GlobalFrozen)));
}

#[test]
fn test_daily_cap_and_24h_rollover() {
    let (env, client, _owner, agent, merchant_ok, _rogue, token) = setup_env();

    // Create a 48h session so it survives the 24h epoch rollover
    let mut allowlist = Vec::new(&env);
    allowlist.push_back(merchant_ok.clone());
    client.create_session(
        &agent,
        &10_0000000,
        &20_0000000,
        &172_800_000, // 48 hours in ms
        &allowlist,
        &symbol_short!("stream"),
    );

    client.execute_agent_payment(&agent, &merchant_ok, &10_0000000, &req_id(&env, 20), &symbol_short!("mpp"));
    client.execute_agent_payment(&agent, &merchant_ok, &10_0000000, &req_id(&env, 21), &symbol_short!("mpp"));

    // 3rd spend exceeds 20-unit daily cap
    let over = client.try_execute_agent_payment(&agent, &merchant_ok, &1_0000000, &req_id(&env, 22), &symbol_short!("mpp"));
    assert_eq!(over, Err(Ok(FirewallError::DailyCapExceeded)));

    // Advance ledger by 86,400 seconds (24 hours) -> rolling window resets
    env.ledger().set_timestamp(1_766_000_000 + 86_400);
    let receipt = client.execute_agent_payment(&agent, &merchant_ok, &8_0000000, &req_id(&env, 23), &symbol_short!("mpp"));
    assert_eq!(receipt.remaining_daily_cap, 12_0000000);
    assert_eq!(token.balance(&merchant_ok), 28_0000000);
}

#[test]
fn test_replay_protection_and_escalation_flow() {
    let (env, client, _owner, agent, merchant_ok, _rogue, token) = setup_env();

    let id = req_id(&env, 30);
    client.execute_agent_payment(&agent, &merchant_ok, &3_0000000, &id, &symbol_short!("x402"));
    let dup = client.try_execute_agent_payment(&agent, &merchant_ok, &3_0000000, &id, &symbol_short!("x402"));
    assert_eq!(dup, Err(Ok(FirewallError::DuplicateRequest)));

    // High-value payment above per_tx_cap (15 units > 10 cap, <= 25 daily cap) -> Escalation!
    let decision = client.check_policy(&agent, &merchant_ok, &15_0000000);
    assert!(!decision.allowed);
    assert!(decision.requires_escalation);

    let esc_id = req_id(&env, 31);
    let esc = client.request_escalation(
        &agent,
        &merchant_ok,
        &15_0000000,
        &esc_id,
        &symbol_short!("x402"),
        &60_000, // 60s ms-TTL
    );
    assert!(!esc.settled);

    // Owner approves within 60s
    env.ledger().set_timestamp(1_766_000_000 + 30);
    let receipt = client.approve_escalation(&esc_id);
    assert_eq!(receipt.amount, 15_0000000);
    assert_eq!(token.balance(&merchant_ok), 18_0000000);
    assert_eq!(client.get_stats().total_escalations_approved, 1);

    // Expired escalation fails
    let exp_id = req_id(&env, 32);
    client.request_escalation(&agent, &merchant_ok, &5_0000000, &exp_id, &symbol_short!("x402"), &60_000);
    env.ledger().set_timestamp(1_766_000_000 + 100);
    let exp_res = client.try_approve_escalation(&exp_id);
    assert_eq!(exp_res, Err(Ok(FirewallError::EscalationExpired)));
}
