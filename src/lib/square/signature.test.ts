import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySquareWebhookSignature } from "./signature";

const signatureKey = "test-signature-key";
const notificationUrl = "https://example.com/api/webhooks/square";
const rawBody = '{"merchant_id":"M1","type":"payment.created","event_id":"evt_1"}';

function sign(key: string, url: string, body: string): string {
  return createHmac("sha256", key).update(url + body).digest("base64");
}

describe("verifySquareWebhookSignature", () => {
  it("accepts a correctly signed request", () => {
    const signatureHeader = sign(signatureKey, notificationUrl, rawBody);
    expect(
      verifySquareWebhookSignature({ signatureKey, notificationUrl, rawBody, signatureHeader }),
    ).toBe(true);
  });

  it("rejects a tampered body", () => {
    const signatureHeader = sign(signatureKey, notificationUrl, rawBody);
    const tamperedBody = rawBody.replace("payment.created", "payment.updated");
    expect(
      verifySquareWebhookSignature({
        signatureKey,
        notificationUrl,
        rawBody: tamperedBody,
        signatureHeader,
      }),
    ).toBe(false);
  });

  it("rejects a signature made with the wrong key", () => {
    const signatureHeader = sign("wrong-key", notificationUrl, rawBody);
    expect(
      verifySquareWebhookSignature({ signatureKey, notificationUrl, rawBody, signatureHeader }),
    ).toBe(false);
  });

  it("rejects a signature computed against the wrong notification URL", () => {
    const signatureHeader = sign(signatureKey, "https://example.com/other-path", rawBody);
    expect(
      verifySquareWebhookSignature({ signatureKey, notificationUrl, rawBody, signatureHeader }),
    ).toBe(false);
  });

  it("rejects a missing signature header", () => {
    expect(
      verifySquareWebhookSignature({
        signatureKey,
        notificationUrl,
        rawBody,
        signatureHeader: null,
      }),
    ).toBe(false);
  });

  it("rejects a non-base64 signature header without throwing", () => {
    expect(() =>
      verifySquareWebhookSignature({
        signatureKey,
        notificationUrl,
        rawBody,
        signatureHeader: "not valid base64!!! \u0000",
      }),
    ).not.toThrow();
    expect(
      verifySquareWebhookSignature({
        signatureKey,
        notificationUrl,
        rawBody,
        signatureHeader: "not valid base64!!! \u0000",
      }),
    ).toBe(false);
  });

  it("rejects a well-formed but wrong-length base64 header without throwing", () => {
    expect(
      verifySquareWebhookSignature({
        signatureKey,
        notificationUrl,
        rawBody,
        signatureHeader: Buffer.from("too short").toString("base64"),
      }),
    ).toBe(false);
  });
});
