// Easypaisa signing / verification (feature #3). All credentials below are
// clearly-fake test values — never a real store id or hash key.
import {
  buildEasypaisaCheckoutFields,
  buildEasypaisaMapString,
  decryptEasypaisaHash,
  encryptEasypaisaHash,
  getEasypaisaConfig,
  verifyEasypaisaCallback,
} from "@/lib/payments/easypaisa";

const FAKE_ENV = {
  EASYPAISA_STORE_ID: "test-store-id",
  EASYPAISA_HASH_KEY: "test-hash-key-16", // 16 chars -> AES-128
  EASYPAISA_ENV: "sandbox",
} as unknown as NodeJS.ProcessEnv;

describe("Easypaisa gateway", () => {
  it("reports configured only when store id + hash key are present", () => {
    expect(getEasypaisaConfig(FAKE_ENV).configured).toBe(true);
    expect(getEasypaisaConfig({} as any).configured).toBe(false);
    expect(getEasypaisaConfig({} as any).missing).toEqual(["EASYPAISA_STORE_ID", "EASYPAISA_HASH_KEY"]);
  });

  it("builds a sorted key=value map string, skipping empty values", () => {
    expect(
      buildEasypaisaMapString({ storeId: "test-store-id", amount: "5000.00", emailAddr: "", orderRefNum: "EP1" })
    ).toBe("amount=5000.00&orderRefNum=EP1&storeId=test-store-id");
  });

  it("encrypts and decrypts the hashed request (round-trip)", () => {
    const map = "amount=5000.00&orderRefNum=EP1&storeId=test-store-id";
    const encrypted = encryptEasypaisaHash(map, "test-hash-key-16");
    expect(encrypted).not.toBe(map);
    expect(decryptEasypaisaHash(encrypted, "test-hash-key-16")).toBe(map);
    // A different key cannot decrypt it.
    expect(() => decryptEasypaisaHash(encrypted, "other-hash-key-1")).toThrow();
  });

  it("builds hosted-checkout fields with a 2-decimal amount", () => {
    const config = getEasypaisaConfig(FAKE_ENV);
    const fields = buildEasypaisaCheckoutFields(
      { orderRefNum: "EPTEST1", amountRupees: 5000, postBackUrl: "https://example.test/callback" },
      config
    );
    expect(fields.storeId).toBe("test-store-id");
    expect(fields.amount).toBe("5000.00");
    expect(fields.orderRefNum).toBe("EPTEST1");
    expect(fields.merchantHashedReq).toBeTruthy();
    const decrypted = decryptEasypaisaHash(fields.merchantHashedReq, "test-hash-key-16");
    expect(decrypted).toContain("storeId=test-store-id");
    expect(decrypted).toContain("orderRefNum=EPTEST1");
    expect(decrypted).toContain("amount=5000.00");
  });

  it("throws when the gateway is not configured", () => {
    expect(() =>
      buildEasypaisaCheckoutFields(
        { orderRefNum: "X", amountRupees: 100, postBackUrl: "https://example.test/cb" },
        getEasypaisaConfig({} as any)
      )
    ).toThrow(/not configured/);
  });

  it("verifies a callback with a success marker and matching amount", () => {
    const ok = verifyEasypaisaCallback(
      { orderRefNum: "EPTEST1", amount: "5000.00", status: "0000" },
      5000
    );
    expect(ok.valid).toBe(true);
    expect(ok.success).toBe(true);
    expect(ok.orderRefNum).toBe("EPTEST1");
  });

  it("rejects a callback whose amount does not match the transaction", () => {
    const bad = verifyEasypaisaCallback(
      { orderRefNum: "EPTEST1", amount: "4999.00", status: "0000" },
      5000
    );
    expect(bad.valid).toBe(false);
    expect(bad.success).toBe(false);
  });

  it("does NOT accept a callback with no confirmable success marker", () => {
    // TO-CONFIRM: the exact Easypaisa success field is unverified in public
    // docs, so a marker-less callback must stay unverified (pending).
    const noMarker = verifyEasypaisaCallback({ orderRefNum: "EPTEST1", amount: "5000.00" }, 5000);
    expect(noMarker.valid).toBe(false);
    expect(noMarker.success).toBe(false);
  });
});
