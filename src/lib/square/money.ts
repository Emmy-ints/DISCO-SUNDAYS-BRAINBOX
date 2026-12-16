/**
 * `payments.amount_cents`/`currency` are integer minor units + a currency
 * code, never a float (see the Square sync schema's comment on `payments`)
 * — this only formats that pair for display, it never does money math.
 */
export function formatMoney(amountCents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
      amountCents / 100,
    );
  } catch {
    // Intl.NumberFormat throws on a currency code it doesn't recognize —
    // fall back rather than let an unexpected Square currency code crash
    // the page.
    return `${(amountCents / 100).toFixed(2)} ${currency}`;
  }
}
