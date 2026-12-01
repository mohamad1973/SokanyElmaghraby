/** Encode / decode Bosta catalog ids stored on CS checklist answer notes. */

const CITY_RE = /bostaCityId:([A-Za-z0-9_-]+)/;
const DISTRICT_RE = /bostaDistrictId:([A-Za-z0-9_-]+)/;

export function encodeBostaCityNote(cityId: string): string {
  const id = String(cityId || "").trim();
  return id ? `bostaCityId:${id}` : "";
}

export function encodeBostaDistrictNote(districtId: string): string {
  const id = String(districtId || "").trim();
  return id ? `bostaDistrictId:${id}` : "";
}

export function parseBostaCityId(note?: string | null): string {
  const match = String(note || "").match(CITY_RE);
  return match?.[1] || "";
}

export function parseBostaDistrictId(note?: string | null): string {
  const match = String(note || "").match(DISTRICT_RE);
  return match?.[1] || "";
}
