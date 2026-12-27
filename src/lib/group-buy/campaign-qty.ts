export type CampaignQtyInput = {
  suggestedQuantity?: number | null;
  reservedQuantity?: number | null;
  fakeReservedQuantity?: number | null;
};

export type CampaignQtySnapshot = {
  target: number;
  fakeReserved: number;
  realReserved: number;
  realCapacity: number;
  remaining: number;
  displayReserved: number;
};

export function campaignQtySnapshot(input: CampaignQtyInput): CampaignQtySnapshot {
  const target = Math.max(0, Math.floor(Number(input.suggestedQuantity) || 0));
  const fakeReserved = Math.max(0, Math.floor(Number(input.fakeReservedQuantity) || 0));
  const realReserved = Math.max(0, Math.floor(Number(input.reservedQuantity) || 0));
  const realCapacity = Math.max(0, target - fakeReserved);
  const remaining = Math.max(0, realCapacity - realReserved);
  const displayReserved = Math.min(target, fakeReserved + realReserved);

  return {
    target,
    fakeReserved,
    realReserved,
    realCapacity,
    remaining,
    displayReserved,
  };
}

export function parseFakeReservedQuantity(value: unknown, suggestedQuantity: number) {
  const fakeReserved = Math.max(0, Math.floor(Number(value) || 0));
  if (fakeReserved >= suggestedQuantity) {
    throw new Error("المحجوز الوهمي لازم يكون أقل من الكمية، علشان يفضل رصيد حقيقي للبيع.");
  }
  return fakeReserved;
}
