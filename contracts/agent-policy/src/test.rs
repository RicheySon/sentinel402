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
        &symbol_short!("x402"),
    );
    assert_eq!(res, Err(Ok(FirewallError::MerchantNotAllowlisted)));

    let outcome = client.guarded_spend(
        &agent,
        &rogue,
        &1_0000000,
        &req_id(&env, 5),
        &symbol_short!("x402"),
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
        &symbol_short!("x402"),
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
        &symbol_short!("x402"),
    );

    client.execute_agent_payment(&agent, &merchant_ok, &10_0000000, &req_id(&env, 20), &symbol_short!("x402"));
    client.execute_agent_payment(&agent, &merchant_ok, &10_0000000, &req_id(&env, 21), &symbol_short!("x402"));

    // 3rd spend exceeds 20-unit daily cap
    let over = client.try_execute_agent_payment(&agent, &merchant_ok, &1_0000000, &req_id(&env, 22), &symbol_short!("x402"));
    assert_eq!(over, Err(Ok(FirewallError::DailyCapExceeded)));

    // Advance ledger by 86,400 seconds (24 hours) -> rolling window resets
    env.ledger().set_timestamp(1_766_000_000 + 86_400);
    let receipt = client.execute_agent_payment(&agent, &merchant_ok, &8_0000000, &req_id(&env, 23), &symbol_short!("x402"));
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


#[test]
fn test_reinitialization_rejected() {
    let (_env, client, owner, _agent, _merchant_ok, _rogue, token) = setup_env();
    let res = client.try_initialize(&owner, &token.address);
    assert_eq!(res, Err(Ok(FirewallError::AlreadyInitialized)));
}

#[test]
#[should_panic]
fn test_unauthorized_withdraw_panics() {
    let env = Env::default();
    env.ledger().set_timestamp(1_766_000_000);
    let admin = Address::generate(&env);
    let owner = Address::generate(&env);
    let attacker = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token_admin = token::StellarAssetClient::new(&env, &sac.address());

    let contract_id = env.register(AgentPolicySmartAccount, ());
    let client = AgentPolicySmartAccountClient::new(&env, &contract_id);

    // Initialize and fund with mocked auths, then clear auths to test unauthorized withdrawal.
    env.mock_all_auths();
    token_admin.mint(&owner, &50_0000000);
    client.initialize(&owner, &sac.address());
    client.deposit(&owner, &50_0000000);

    env.mock_auths(&[]);
    client.withdraw(&attacker, &10_0000000);
}

#[test]
fn test_zero_and_negative_amounts_rejected() {
    let (env, client, owner, agent, merchant_ok, _rogue, _token) = setup_env();

    assert_eq!(client.try_deposit(&owner, &0), Err(Ok(FirewallError::InvalidAmount)));
    assert_eq!(client.try_deposit(&owner, &-1), Err(Ok(FirewallError::InvalidAmount)));
    assert_eq!(client.try_withdraw(&owner, &0), Err(Ok(FirewallError::InvalidAmount)));
    assert_eq!(client.try_withdraw(&owner, &-500), Err(Ok(FirewallError::InvalidAmount)));

    assert_eq!(
        client.try_execute_agent_payment(&agent, &merchant_ok, &0, &req_id(&env, 101), &symbol_short!("x402")),
        Err(Ok(FirewallError::InvalidAmount))
    );
    assert_eq!(
        client.try_execute_agent_payment(&agent, &merchant_ok, &-100, &req_id(&env, 102), &symbol_short!("x402")),
        Err(Ok(FirewallError::InvalidAmount))
    );
    assert_eq!(
        client.try_request_escalation(&agent, &merchant_ok, &0, &req_id(&env, 103), &symbol_short!("x402"), &60_000),
        Err(Ok(FirewallError::InvalidAmount))
    );
    assert_eq!(
        client.try_request_escalation(&agent, &merchant_ok, &-1, &req_id(&env, 104), &symbol_short!("x402"), &60_000),
        Err(Ok(FirewallError::InvalidAmount))
    );
}

#[test]
fn test_escalation_overwrite_and_replay_prevented() {
    let (env, client, _owner, agent, merchant_ok, _rogue, _token) = setup_env();

    let esc_id = req_id(&env, 110);
    client.request_escalation(&agent, &merchant_ok, &15_0000000, &esc_id, &symbol_short!("x402"), &60_000);

    // Front-running / overwriting an existing pending escalation with the same request_id must fail.
    let overwrite_pending = client.try_request_escalation(
        &agent,
        &merchant_ok,
        &20_0000000,
        &esc_id,
        &symbol_short!("x402"),
        &60_000,
    );
    assert_eq!(overwrite_pending, Err(Ok(FirewallError::DuplicateRequest)));

    // Owner approves the original escalation.
    client.approve_escalation(&esc_id);

    // Second approval must fail.
    assert_eq!(
        client.try_approve_escalation(&esc_id),
        Err(Ok(FirewallError::EscalationAlreadySettled))
    );

    // Re-creating an escalation with an already-settled request_id must fail.
    let replay_esc = client.try_request_escalation(
        &agent,
        &merchant_ok,
        &15_0000000,
        &esc_id,
        &symbol_short!("x402"),
        &60_000,
    );
    assert_eq!(replay_esc, Err(Ok(FirewallError::DuplicateRequest)));
}

#[test]
fn test_approve_escalation_enforces_freeze_allowlist_and_expiry() {
    let (env, client, _owner, agent, merchant_ok, _rogue, _token) = setup_env();

    // Case 1: Agent frozen after escalation was created -> approval must fail.
    let id1 = req_id(&env, 120);
    client.request_escalation(&agent, &merchant_ok, &12_0000000, &id1, &symbol_short!("x402"), &60_000);
    client.freeze_agent(&agent, &symbol_short!("compromis"));
    assert_eq!(client.try_approve_escalation(&id1), Err(Ok(FirewallError::AgentFrozen)));
    client.unfreeze_agent(&agent);

    // Case 2: Merchant removed from allowlist after escalation was created -> approval must fail.
    client.update_allowlist(&agent, &merchant_ok, &false);
    assert_eq!(
        client.try_approve_escalation(&id1),
        Err(Ok(FirewallError::MerchantNotAllowlisted))
    );
    client.update_allowlist(&agent, &merchant_ok, &true);

    // Case 3: Global freeze blocks escalation approval.
    client.set_global_freeze(&true);
    assert_eq!(client.try_approve_escalation(&id1), Err(Ok(FirewallError::GlobalFrozen)));
    client.set_global_freeze(&false);

    // Case 4: Session expired before escalation approval -> approval must fail.
    let id2 = req_id(&env, 121);
    // Session expires at +3600s; create escalation with 2h TTL, then advance past session expiry.
    client.request_escalation(&agent, &merchant_ok, &12_0000000, &id2, &symbol_short!("x402"), &7_200_000);
    env.ledger().set_timestamp(1_766_000_000 + 4_000);
    assert_eq!(client.try_approve_escalation(&id2), Err(Ok(FirewallError::SessionExpired)));
}

#[test]
fn test_i128_max_daily_cap_overflow_rejected() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_766_000_000);

    let admin = Address::generate(&env);
    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let merchant = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token_admin = token::StellarAssetClient::new(&env, &sac.address());
    token_admin.mint(&owner, &1_000_000);

    let contract_id = env.register(AgentPolicySmartAccount, ());
    let client = AgentPolicySmartAccountClient::new(&env, &contract_id);
    client.initialize(&owner, &sac.address());
    client.deposit(&owner, &1_000_000);

    let mut allowlist = Vec::new(&env);
    allowlist.push_back(merchant.clone());
    client.create_session(&agent, &i128::MAX, &i128::MAX, &3_600_000, &allowlist, &symbol_short!("ovf"));

    // First small spend succeeds (spent_in_epoch = 100).
    client.execute_agent_payment(&agent, &merchant, &100, &req_id(&env, 130), &symbol_short!("x402"));

    // Attempting i128::MAX would overflow spent + amount; must fail with DailyCapExceeded (not saturate!).
    let res = client.try_execute_agent_payment(&agent, &merchant, &i128::MAX, &req_id(&env, 131), &symbol_short!("x402"));
    assert_eq!(res, Err(Ok(FirewallError::DailyCapExceeded)));
}

#[test]
fn test_invalid_policy_and_self_transfer_rejected() {
    let (env, client, owner, agent, merchant_ok, _rogue, token) = setup_env();
    let contract_addr = client.address.clone();

    let mut list = Vec::new(&env);
    list.push_back(merchant_ok.clone());
    list.push_back(merchant_ok.clone()); // duplicate should be deduplicated

    let s = client.create_session(&agent, &5_0000000, &20_0000000, &3_600_000, &list, &symbol_short!("dedup"));
    assert_eq!(s.allowlist.len(), 1);

    // per_tx_cap > daily_cap rejected
    assert_eq!(
        client.try_create_session(&agent, &30_0000000, &20_0000000, &3_600_000, &list, &symbol_short!("bad")),
        Err(Ok(FirewallError::InvalidPolicy))
    );
    // ttl_ms == 0 rejected
    assert_eq!(
        client.try_create_session(&agent, &5_0000000, &20_0000000, &0, &list, &symbol_short!("bad")),
        Err(Ok(FirewallError::InvalidPolicy))
    );
    // Self-address in allowlist or withdraw rejected
    assert_eq!(
        client.try_update_allowlist(&agent, &contract_addr, &true),
        Err(Ok(FirewallError::InvalidPolicy))
    );
    assert_eq!(
        client.try_withdraw(&contract_addr, &1_0000000),
        Err(Ok(FirewallError::InvalidPolicy))
    );
    // Valid owner withdraw works and updates balance
    let owner_before = token.balance(&owner);
    let bal_before = client.vault_balance();
    let bal_after = client.withdraw(&owner, &10_0000000);
    assert_eq!(bal_after, bal_before - 10_0000000);
    assert_eq!(token.balance(&owner), owner_before + 10_0000000);
}
