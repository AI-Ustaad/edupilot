// JazzCash signing / verification (feature #3). All credentials below are
// clearly-fake test values — never a real merchant id, password or salt.
import {
  buildJazzCashCheckoutFields,
  getJazzCashConfig,
  jazzCashSecureHash,
  verifyJazzCashCallback,
} from "@/lib/payments/jazzcash";

const FAKE_ENV = {
  JAZZCASH_MERCHANT_ID: "test-merchant-id",
  JAZZCASH_PASSWORD: "test-password",
  JAZZCASH_INTEGRITY_SALT: "test-integrity-salt",
  JAZZCASH_ENV: "sandbox",
} as unknown as NodeJS.ProcessEnv;

describe("JazzCash gateway", () => {
  it("reports configured only when all three env vars are present", () => {
    expect(getJazzCashConfig(FAKE_ENV).configured).toBe(true);
    expect(getJazzCashConfig({} as any).configured).toBe(false);
    expect(getJazzCashConfig({} as any).missing).toEqual([
      "JAZZCASH_MERCHANT_ID",
      "JAZZCASH_PASSWORD",
      "JAZZCASH_INTEGRITY_SALT",
    ]);
  });

  it("hashes sorted non-empty values with the salt prepended, excluding pp_SecureHash", () => {
    const fields = { pp_B: "2", pp_A: "1", pp_Empty: "", pp_SecureHash: "old" };
    const hash = jazzCashSecureHash(fields, "test-integrity-salt");
    // Recompute independently: message = salt + "&" + values in key order.
    const { createHmac } = require("crypto");
    const expected = createHmac("sha256", "test-integrity-salt")
      .update("test-integrity-salt&1&2")
      .digest("hex")
      .toUpperCase();
    expect(hash).toBe(expected);
    // Key order in the input object must not matter.
    expect(jazzCashSecureHash({ pp_A: "1", pp_B: "2" }, "test-integrity-salt")).toBe(hash);
  });

  it("builds a signed checkout form with the amount in paisa", () => {
    const config = getJazzCashConfig(FAKE_ENV);
    const fields = buildJazzCashCheckoutFields(
      { txnRefNo: "TXNTEST1", amountRupees: 5000, returnUrl: "https://example.test/callback" },
      config,
      new Date("2026-12-08T10:00:00Z")
    );
    expect(fields.pp_Amount).toBe("500000"); // Rs 5000 -> 500000 paisa
    expect(fields.pp_MerchantID).toBe("test-merchant-id");
    expect(fields.pp_TxnCurrency).toBe("PKR");
    expect(fields.pp_TxnRefNo).toBe("TXNTEST1");
    expect(fields.pp_SecureHash).toBe(jazzCashSecureHash(fields, "test-integrity-salt"));
  });

  it("throws when the gateway is not configured", () => {
    expect(() =>
      buildJazzCashCheckoutFields(
        { txnRefNo: "X", amountRupees: 100, returnUrl: "https://example.test/cb" },
        getJazzCashConfig({} as any)
      )
    ).toThrow(/not configured/);
  });

  it("verifies a genuine callback and rejects a tampered amount", () => {
    const config = getJazzCashConfig(FAKE_ENV);
    const fields = buildJazzCashCheckoutFields(
      { txnRefNo: "TXNTEST2", amountRupees: 2500, returnUrl: "https://example.test/callback" },
      config
    );
    const genuine: Record<string, string> = { ...fields, pp_ResponseCode: "000", pp_ResponseMessage: "Success" };
    genuine.pp_SecureHash = jazzCashSecureHash(genuine, "test-integrity-salt");
    const ok = verifyJazzCashCallback(genuine, config);
    expect(ok.valid).toBe(true);
    expect(ok.success).toBe(true);
    expect(ok.amountPaisa).toBe(250000);

    // Tamper with the amount after signing: hash must fail.
    const tampered = { ...genuine, pp_Amount: "999999" };
    const bad = verifyJazzCashCallback(tampered, config);
    expect(bad.valid).toBe(false);
    expect(bad.success).toBe(false);
  });

  it("rejects a callback with no hash and a non-000 response code", () => {
    const config = getJazzCashConfig(FAKE_ENV);
    expect(verifyJazzCashCallback({ pp_TxnRefNo: "X" }, config).valid).toBe(false);
    const fields = buildJazzCashCheckoutFields(
      { txnRefNo: "TXNTEST3", amountRupees: 100, returnUrl: "https://example.test/callback" },
      config
    );
    const failed: Record<string, string> = { ...fields, pp_ResponseCode: "999", pp_ResponseMessage: "Failed" };
    failed.pp_SecureHash = jazzCashSecureHash(failed, "test-integrity-salt");
    const result = verifyJazzCashCallback(failed, config);
    expect(result.valid).toBe(true);
    expect(result.success).toBe(false);
  });
});
