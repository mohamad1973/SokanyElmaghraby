export function temimaShippingFeeAmount(isLarge: boolean) {
  return isLarge ? 100 : 75;
}

export function temimaShippingFeeText(isLarge: boolean) {
  return String(temimaShippingFeeAmount(isLarge));
}
