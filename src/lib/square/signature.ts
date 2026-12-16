import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Square's webhook signature scheme (Notifications v2): the sender
 * computes base64(HMAC-SHA256(signature_key, notification_url + raw_body))
 * and sends it in the `x-square-hmacsha256-signature` header. The
 * notification_url must be the *exact* URL configured for the webhook
 * subscription in Square's Developer Dashboard (scheme, host and path) —
 * a mismatch there (e.g. a trailing slash, or http vs. https) makes every
 * signature fail even though the request really did come from Square.
 *
 * Verification runs on the raw request body text, before any JSON.parse —
 * re-serializing a parsed object would not reliably reproduce Square's
 * original bytes (key order, whitespace), so the caller must pass the
 * untouched string.
 */
export function verifySquareWebhookSignature(params: {
  signatureKey: string;
  notificationUrl: string;
  rawBody: string;
  signatureHeader: string | null;
}): boolean {
  const { signatureKey, notificationUrl, rawBody, signatureHeader } = params;
  if (!signatureHeader) return false;

  const expected = createHmac("sha256", signatureKey)
    .update(notificationUrl + rawBody)
    .digest();

  let provided: Buffer;
  try {
    provided = Buffer.from(signatureHeader, "base64");
  } catch {
    return false;
  }

  // timingSafeEqual throws on a length mismatch rather than returning
  // false, and an attacker-controlled header is exactly the input it
  // can't be trusted to always match — check length first.
  if (provided.length !== expected.length) return false;

  return timingSafeEqual(provided, expected);
}
