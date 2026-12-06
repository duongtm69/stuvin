import type Stripe from 'stripe'

const id = (value: string | { id: string }) =>
  typeof value === 'string' ? value : value.id

/** Copy mutable phase settings explicitly; preserve discounts, taxes and merchant destinations. */
export function copySchedulePhase(
  phase: Stripe.SubscriptionSchedule.Phase,
): Stripe.SubscriptionScheduleUpdateParams.Phase {
  const discount = (entry: Stripe.SubscriptionSchedule.Phase.Discount) =>
    entry.discount
      ? { discount: id(entry.discount) }
      : entry.promotion_code
        ? { promotion_code: id(entry.promotion_code) }
        : entry.coupon
          ? { coupon: id(entry.coupon) }
          : {}
  return {
    items: phase.items.map((item) => ({
      price: id(item.price),
      quantity: item.quantity ?? 1,
      ...(item.tax_rates ? { tax_rates: item.tax_rates.map(id) } : {}),
      ...(item.discounts?.length
        ? { discounts: item.discounts.map(discount) }
        : {}),
      ...(item.billing_thresholds
        ? {
            billing_thresholds:
              item.billing_thresholds.usage_gte === null
                ? ('' as const)
                : { usage_gte: item.billing_thresholds.usage_gte },
          }
        : {}),
    })),
    start_date: phase.start_date,
    end_date: phase.end_date,
    ...(phase.application_fee_percent !== null
      ? { application_fee_percent: phase.application_fee_percent }
      : {}),
    ...(phase.automatic_tax
      ? {
          automatic_tax: {
            enabled: phase.automatic_tax.enabled,
            ...(phase.automatic_tax.liability
              ? {
                  liability: {
                    type: phase.automatic_tax.liability.type,
                    ...(phase.automatic_tax.liability.account
                      ? { account: id(phase.automatic_tax.liability.account) }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(phase.billing_cycle_anchor
      ? { billing_cycle_anchor: phase.billing_cycle_anchor }
      : {}),
    ...(phase.billing_thresholds
      ? {
          billing_thresholds:
            phase.billing_thresholds.amount_gte === null
              ? ('' as const)
              : {
                  amount_gte: phase.billing_thresholds.amount_gte,
                  ...(phase.billing_thresholds.reset_billing_cycle_anchor !==
                  null
                    ? {
                        reset_billing_cycle_anchor:
                          phase.billing_thresholds.reset_billing_cycle_anchor,
                      }
                    : {}),
                },
        }
      : {}),
    ...(phase.collection_method
      ? { collection_method: phase.collection_method }
      : {}),
    currency: phase.currency,
    ...(phase.default_payment_method
      ? { default_payment_method: id(phase.default_payment_method) }
      : {}),
    ...(phase.default_tax_rates
      ? { default_tax_rates: phase.default_tax_rates.map(id) }
      : {}),
    ...(phase.description !== null ? { description: phase.description } : {}),
    ...(phase.discounts?.length
      ? { discounts: phase.discounts.map(discount) }
      : phase.coupon
        ? { coupon: id(phase.coupon) }
        : {}),
    ...(phase.invoice_settings
      ? {
          invoice_settings: {
            ...(phase.invoice_settings.account_tax_ids
              ? {
                  account_tax_ids:
                    phase.invoice_settings.account_tax_ids.map(id),
                }
              : {}),
            ...(phase.invoice_settings.days_until_due !== null
              ? { days_until_due: phase.invoice_settings.days_until_due }
              : {}),
            ...(phase.invoice_settings.issuer
              ? {
                  issuer: {
                    type: phase.invoice_settings.issuer.type,
                    ...(phase.invoice_settings.issuer.account
                      ? { account: id(phase.invoice_settings.issuer.account) }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(phase.metadata ? { metadata: phase.metadata } : {}),
    ...(phase.on_behalf_of ? { on_behalf_of: id(phase.on_behalf_of) } : {}),
    proration_behavior: phase.proration_behavior,
    ...(phase.transfer_data
      ? {
          transfer_data: {
            destination: id(phase.transfer_data.destination),
            ...(phase.transfer_data.amount_percent !== null
              ? { amount_percent: phase.transfer_data.amount_percent }
              : {}),
          },
        }
      : {}),
    ...(phase.trial_end ? { trial_end: phase.trial_end } : {}),
    ...(phase.add_invoice_items?.length
      ? {
          add_invoice_items: phase.add_invoice_items.map((item) => ({
            price: id(item.price),
            ...(item.quantity !== null ? { quantity: item.quantity } : {}),
            ...(item.tax_rates ? { tax_rates: item.tax_rates.map(id) } : {}),
            ...(item.discounts?.length
              ? { discounts: item.discounts.map(discount) }
              : {}),
          })),
        }
      : {}),
  }
}
