export const TEMIMA_SHIPPING_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function isValidTemimaShippingCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10;
}

export function temimaShippingCountOf(value: unknown): number {
  const count = Number(value);
  return isValidTemimaShippingCount(count) ? count : 1;
}

export function temimaShippingFeeAmount(isLarge: boolean, shippingCount: number = 1) {
  const count = temimaShippingCountOf(shippingCount);
  if (count > 1) return 75 * count;
  return isLarge ? 100 : 75;
}

export function temimaShippingFeeText(isLarge: boolean, shippingCount: number = 1) {
  return String(temimaShippingFeeAmount(isLarge, shippingCount));
}

export function temimaShippingCalculation(fee: number, shippingCount: number = 1) {
  const count = temimaShippingCountOf(shippingCount);
  return count > 1 ? `75 × ${count} = ${75 * count} ج` : `${fee} ج`;
}
