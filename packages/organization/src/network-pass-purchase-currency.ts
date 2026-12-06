import type { NetworkPurchaseCurrencyPolicy } from './network-pass-purchase.contract'
import { NETWORK_PURCHASE_CURRENCY_SCALES } from './network-pass-purchase-currency-registry'

/** Pinned financial minor units; historical results do not change when ICU display data changes. Provider support remains separate. */
export function networkPurchaseCurrencyPolicy(): NetworkPurchaseCurrencyPolicy {
  return {
    recognizedScale(currency) {
      if (!/^[A-Z]{3}$/u.test(currency) || !Object.hasOwn(NETWORK_PURCHASE_CURRENCY_SCALES, currency)) return null
      return NETWORK_PURCHASE_CURRENCY_SCALES[currency] ?? null
    },
  }
}
