import { findBostaCity, normalizeArabicCityKey } from "@/lib/shipping/bosta-zones";

type PlaceHint = {
  token: string;
  governorate: string;
  districtQuery: string;
};

/**
 * Free-text address must not infer or rematch governorate/district.
 * Similar shop names (e.g. حلواني) used to false-match district hints (حلوان).
 * Place comes only from agent Bosta picks / saved card fields.
 */
export function inferPlaceFromAddress(_address: string): PlaceHint | null {
  return null;
}

export function addressDistrictQueries(_address: string): string[] {
  return [];
}

export function governorateAddressConflict(input: {
  governorate?: string | null;
  address?: string | null;
}): { conflict: boolean; message: string; inferredGovernorate: string; place: string } {
  void input;
  return { conflict: false, message: "", inferredGovernorate: "", place: "" };
}

export function areaIsGovernorateName(area: string, governorate: string) {
  const areaKey = normalizeArabicCityKey(area);
  const govKey = normalizeArabicCityKey(findBostaCity(governorate)?.nameAr || governorate);
  if (!areaKey || !govKey) return false;
  return areaKey === govKey;
}
