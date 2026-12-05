import { findBostaCity, normalizeArabicCityKey } from "@/lib/shipping/bosta-zones";

type PlaceHint = {
  token: string;
  governorate: string;
  districtQuery: string;
};

/** Longer tokens first so «الشيخ زايد» wins over a bare «زايد». */
const ADDRESS_PLACE_HINTS: PlaceHint[] = [
  { token: "الشيخ زايد", governorate: "الجيزة", districtQuery: "الشيخ زايد" },
  { token: "شيخ زايد", governorate: "الجيزة", districtQuery: "الشيخ زايد" },
  { token: "sheikh zayed", governorate: "الجيزة", districtQuery: "الشيخ زايد" },
  { token: "elsheikh zayed", governorate: "الجيزة", districtQuery: "الشيخ زايد" },
  { token: "الخمايل", governorate: "الجيزة", districtQuery: "الخمايل" },
  { token: "الخمائل", governorate: "الجيزة", districtQuery: "الخمايل" },
  { token: "khamayel", governorate: "الجيزة", districtQuery: "الخمايل" },
  { token: "اكتوبر", governorate: "الجيزة", districtQuery: "اكتوبر" },
  { token: "أكتوبر", governorate: "الجيزة", districtQuery: "اكتوبر" },
  { token: "october", governorate: "الجيزة", districtQuery: "اكتوبر" },
  { token: "زايد", governorate: "الجيزة", districtQuery: "الشيخ زايد" },
  { token: "الهرم", governorate: "الجيزة", districtQuery: "الهرم" },
  { token: "فيصل", governorate: "الجيزة", districtQuery: "فيصل" },
  { token: "الدقي", governorate: "الجيزة", districtQuery: "الدقي" },
  { token: "المهندسين", governorate: "الجيزة", districtQuery: "المهندسين" },
  { token: "العجوزه", governorate: "الجيزة", districtQuery: "العجوزة" },
  { token: "العجوزة", governorate: "الجيزة", districtQuery: "العجوزة" },
  { token: "امبابه", governorate: "الجيزة", districtQuery: "امبابة" },
  { token: "إمبابة", governorate: "الجيزة", districtQuery: "امبابة" },
  { token: "امبابة", governorate: "الجيزة", districtQuery: "امبابة" },
  { token: "حدائق الاهرام", governorate: "الجيزة", districtQuery: "حدائق الاهرام" },
  { token: "حدائق الأهرام", governorate: "الجيزة", districtQuery: "حدائق الاهرام" },
  { token: "القريه الذكيه", governorate: "الجيزة", districtQuery: "القريه الذكيه" },
  { token: "القرية الذكية", governorate: "الجيزة", districtQuery: "القريه الذكيه" },
  { token: "مدينه نصر", governorate: "القاهرة", districtQuery: "مدينة نصر" },
  { token: "مدينة نصر", governorate: "القاهرة", districtQuery: "مدينة نصر" },
  { token: "مصر الجديده", governorate: "القاهرة", districtQuery: "مصر الجديدة" },
  { token: "مصر الجديدة", governorate: "القاهرة", districtQuery: "مصر الجديدة" },
  { token: "المعادي", governorate: "القاهرة", districtQuery: "المعادي" },
  { token: "حلوان", governorate: "القاهرة", districtQuery: "حلوان" },
  { token: "التجمع", governorate: "القاهرة", districtQuery: "التجمع" },
  { token: "القاهره الجديده", governorate: "القاهرة", districtQuery: "القاهرة الجديدة" },
  { token: "القاهرة الجديدة", governorate: "القاهرة", districtQuery: "القاهرة الجديدة" },
];

function compactAddress(value: string) {
  return normalizeArabicCityKey(value).replace(/[^\u0600-\u06FFa-z0-9]/g, "");
}

export function inferPlaceFromAddress(address: string): PlaceHint | null {
  const haystack = compactAddress(address);
  if (!haystack) return null;
  const ranked = [...ADDRESS_PLACE_HINTS].sort(
    (left, right) => compactAddress(right.token).length - compactAddress(left.token).length,
  );
  for (const hint of ranked) {
    const needle = compactAddress(hint.token);
    if (needle.length >= 3 && haystack.includes(needle)) return hint;
  }
  return null;
}

export function addressDistrictQueries(address: string): string[] {
  const haystack = compactAddress(address);
  if (!haystack) return [];
  const queries: string[] = [];
  const ranked = [...ADDRESS_PLACE_HINTS].sort(
    (left, right) => compactAddress(right.token).length - compactAddress(left.token).length,
  );
  for (const hint of ranked) {
    const needle = compactAddress(hint.token);
    if (needle.length >= 3 && haystack.includes(needle) && !queries.includes(hint.districtQuery)) {
      queries.push(hint.districtQuery);
    }
  }
  return queries;
}

function sameGovernorate(left: string, right: string) {
  const a = findBostaCity(left)?.nameAr || left;
  const b = findBostaCity(right)?.nameAr || right;
  const leftKey = normalizeArabicCityKey(a);
  const rightKey = normalizeArabicCityKey(b);
  return Boolean(leftKey && rightKey && leftKey === rightKey);
}

export function governorateAddressConflict(input: {
  governorate?: string | null;
  address?: string | null;
}): { conflict: boolean; message: string; inferredGovernorate: string; place: string } {
  const governorate = String(input.governorate || "").trim();
  const address = String(input.address || "").trim();
  const inferred = inferPlaceFromAddress(address);
  if (!inferred || !governorate) {
    return { conflict: false, message: "", inferredGovernorate: inferred?.governorate || "", place: inferred?.token || "" };
  }
  if (sameGovernorate(governorate, inferred.governorate)) {
    return { conflict: false, message: "", inferredGovernorate: inferred.governorate, place: inferred.token };
  }
  return {
    conflict: true,
    inferredGovernorate: inferred.governorate,
    place: inferred.token,
    message: `العنوان فيه «${inferred.token}» وده تابع لـ${inferred.governorate}، لكن المحافظة على الكارت ${governorate}. اختاري المحافظة والمنطقة من قائمة بوسطة قبل الطباعة.`,
  };
}

export function areaIsGovernorateName(area: string, governorate: string) {
  const areaKey = normalizeArabicCityKey(area);
  const govKey = normalizeArabicCityKey(findBostaCity(governorate)?.nameAr || governorate);
  if (!areaKey || !govKey) return false;
  return areaKey === govKey;
}
