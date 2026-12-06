type PriceWindow = { status: string; effectiveFrom?: string | Date; effectiveTo?: string | Date | null }

/** A scheduled price must not replace the price displayed as payable today. */
export function currentOfferingPrice<T extends PriceWindow>(prices?: readonly T[] | null, at = new Date()): T | undefined {
  return prices?.filter(price => price.status === 'ACTIVE'
    && (!price.effectiveFrom || new Date(price.effectiveFrom).getTime() <= at.getTime())
    && (!price.effectiveTo || new Date(price.effectiveTo).getTime() > at.getTime()))
    .sort((a, b) => new Date(b.effectiveFrom ?? 0).getTime() - new Date(a.effectiveFrom ?? 0).getTime())[0]
}
