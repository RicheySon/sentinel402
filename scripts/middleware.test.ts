import test from "node:test";
import assert from "node:assert/strict";
import { buildX402ChallengeHeaders, parseX402Challenge, randomRequestIdHex } from "../src/lib/sentinel-sdk";
import { FIREWALL_REASON_MAP, formatStroops, xlmToStroops } from "../src/lib/config";

test("x402 challenge header builder and parser roundtrip", () => {
  const reqId = randomRequestIdHex();
  const headers = buildX402ChallengeHeaders({
    protocol: "x402",
    merchant: "GCDWDH4XVDT7NCVJ2HQ6EAJ6QQVDWIINDY2DB3ATRZB2R55XKHRAA2T3",
    amountStroops: xlmToStroops(0.5),
    resource: "/api/market-feed",
    requestIdHex: reqId,
    description: "Real-time Stellar orderbook snapshot",
  });

  const parsed = parseX402Challenge(headers);
  assert.ok(parsed);
  assert.equal(parsed.protocol, "x402");
  assert.equal(parsed.amountStroops, 5000000n);
  assert.equal(parsed.requestIdHex, reqId);
  assert.equal(parsed.resource, "/api/market-feed");
});

test("custom protocol label header parsing", () => {
  const headers = new Headers(
    buildX402ChallengeHeaders({
      protocol: "custom_label",
      merchant: "GDLESIIE6VTHEORHCUXERMWRKCJ5VM54DGWUPQNUHVIGFF6ML6CJ23RP",
      amountStroops: 250000000n,
      resource: "/api/unverified-llm",
    })
  );
  const parsed = parseX402Challenge(headers);
  assert.ok(parsed);
  assert.equal(parsed.protocol, "custom_label");
  assert.equal(parsed.amountStroops, 250000000n);
});

test("stroops formatting and reason code mapping", () => {
  assert.equal(formatStroops("15000000"), "1.5");
  assert.equal(formatStroops("100000000"), "10");
  assert.equal(FIREWALL_REASON_MAP[9].code, "MERCHANT_NOT_ALLOWLISTED");
  assert.equal(FIREWALL_REASON_MAP[10].code, "PER_TX_CAP_EXCEEDED");
  assert.equal(FIREWALL_REASON_MAP[7].code, "AGENT_FROZEN");
});
