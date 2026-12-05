export type FulfillmentMode = "internal" | "bosta";

export const INTERNAL_GOVERNORATE_KEYS = [
  "القاهرة",
  "cairo",
  "القاهره",
  "eg-01",
  "eg-c",
  "الجيزة",
  "giza",
  "الجيزه",
  "eg-02",
  "eg-25",
  "eg-gz",
];

export function normalizeGovernorateKey(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

export function isInternalGovernorate(governorate: string) {
  const key = normalizeGovernorateKey(governorate);
  return INTERNAL_GOVERNORATE_KEYS.some((candidate) => key.includes(normalizeGovernorateKey(candidate)));
}

export function resolveFulfillmentMode(governorate: string): FulfillmentMode {
  return isInternalGovernorate(governorate) ? "internal" : "bosta";
}

/** Live Bosta catalog codes from GET /cities. Names stay the source of truth; codes follow Bosta. */
export const BOSTA_LIVE_CITY_CODES: Record<string, { code: string; nameAr: string }> = {
  "EG-01": { code: "EG-01", nameAr: "القاهرة" },
  "EG-02": { code: "EG-02", nameAr: "الإسكندرية" },
  "EG-03": { code: "EG-03", nameAr: "الساحل الشمالي" },
  "EG-04": { code: "EG-04", nameAr: "البحيرة" },
  "EG-05": { code: "EG-05", nameAr: "الدقهلية" },
  "EG-06": { code: "EG-06", nameAr: "القليوبية" },
  "EG-07": { code: "EG-07", nameAr: "الغربية" },
  "EG-08": { code: "EG-08", nameAr: "كفر الشيخ" },
  "EG-09": { code: "EG-09", nameAr: "المنوفية" },
  "EG-10": { code: "EG-10", nameAr: "الشرقية" },
  "EG-11": { code: "EG-11", nameAr: "الإسماعيلية" },
  "EG-12": { code: "EG-12", nameAr: "السويس" },
  "EG-13": { code: "EG-13", nameAr: "بورسعيد" },
  "EG-14": { code: "EG-14", nameAr: "دمياط" },
  "EG-15": { code: "EG-15", nameAr: "الفيوم" },
  "EG-16": { code: "EG-16", nameAr: "بني سويف" },
  "EG-17": { code: "EG-17", nameAr: "أسيوط" },
  "EG-18": { code: "EG-18", nameAr: "سوهاج" },
  "EG-19": { code: "EG-19", nameAr: "المنيا" },
  "EG-20": { code: "EG-20", nameAr: "قنا" },
  "EG-21": { code: "EG-21", nameAr: "أسوان" },
  "EG-22": { code: "EG-22", nameAr: "الأقصر" },
  "EG-23": { code: "EG-23", nameAr: "البحر الأحمر" },
  "EG-24": { code: "EG-24", nameAr: "الوادي الجديد" },
  "EG-25": { code: "EG-25", nameAr: "الجيزة" },
  "EG-26": { code: "EG-26", nameAr: "جنوب سيناء" },
  "EG-27": { code: "EG-27", nameAr: "شمال سيناء" },
  "EG-28": { code: "EG-28", nameAr: "مطروح" },
};

export const BOSTA_CITY_MAP: Record<string, { code: string; nameAr: string }> = {
  "القاهرة": { code: "EG-01", nameAr: "القاهرة" },
  "القاهره": { code: "EG-01", nameAr: "القاهرة" },
  cairo: { code: "EG-01", nameAr: "القاهرة" },
  "الجيزة": { code: "EG-25", nameAr: "الجيزة" },
  "الجيزه": { code: "EG-25", nameAr: "الجيزة" },
  giza: { code: "EG-25", nameAr: "الجيزة" },
  "الإسكندرية": { code: "EG-02", nameAr: "الإسكندرية" },
  "الاسكندرية": { code: "EG-02", nameAr: "الإسكندرية" },
  "الإسكندريه": { code: "EG-02", nameAr: "الإسكندرية" },
  "الاسكندريه": { code: "EG-02", nameAr: "الإسكندرية" },
  alexandria: { code: "EG-02", nameAr: "الإسكندرية" },
  "الدقهلية": { code: "EG-05", nameAr: "الدقهلية" },
  dakahlia: { code: "EG-05", nameAr: "الدقهلية" },
  "البحر الأحمر": { code: "EG-23", nameAr: "البحر الأحمر" },
  "البحيرة": { code: "EG-04", nameAr: "البحيرة" },
  beheira: { code: "EG-04", nameAr: "البحيرة" },
  "الفيوم": { code: "EG-15", nameAr: "الفيوم" },
  fayoum: { code: "EG-15", nameAr: "الفيوم" },
  "الغربية": { code: "EG-07", nameAr: "الغربية" },
  gharbia: { code: "EG-07", nameAr: "الغربية" },
  "الإسماعيلية": { code: "EG-11", nameAr: "الإسماعيلية" },
  ismailia: { code: "EG-11", nameAr: "الإسماعيلية" },
  "المنوفية": { code: "EG-09", nameAr: "المنوفية" },
  monufia: { code: "EG-09", nameAr: "المنوفية" },
  "المنيا": { code: "EG-19", nameAr: "المنيا" },
  minya: { code: "EG-19", nameAr: "المنيا" },
  "القليوبية": { code: "EG-06", nameAr: "القليوبية" },
  qalyubia: { code: "EG-06", nameAr: "القليوبية" },
  "الوادي الجديد": { code: "EG-24", nameAr: "الوادي الجديد" },
  "شمال سيناء": { code: "EG-27", nameAr: "شمال سيناء" },
  "شرق سيناء": { code: "EG-27", nameAr: "شمال سيناء" },
  "كفر الشيخ": { code: "EG-08", nameAr: "كفر الشيخ" },
  "كفرالشيخ": { code: "EG-08", nameAr: "كفر الشيخ" },
  "مطروح": { code: "EG-28", nameAr: "مطروح" },
  matrouh: { code: "EG-28", nameAr: "مطروح" },
  "أسوان": { code: "EG-21", nameAr: "أسوان" },
  aswan: { code: "EG-21", nameAr: "أسوان" },
  "أسيوط": { code: "EG-17", nameAr: "أسيوط" },
  assiut: { code: "EG-17", nameAr: "أسيوط" },
  "بني سويف": { code: "EG-16", nameAr: "بني سويف" },
  "بنى سويف": { code: "EG-16", nameAr: "بني سويف" },
  "بنيسويف": { code: "EG-16", nameAr: "بني سويف" },
  "بنىسويف": { code: "EG-16", nameAr: "بني سويف" },
  "beni suef": { code: "EG-16", nameAr: "بني سويف" },
  "beni-suef": { code: "EG-16", nameAr: "بني سويف" },
  "bani sweif": { code: "EG-16", nameAr: "بني سويف" },
  "banisweif": { code: "EG-16", nameAr: "بني سويف" },
  "بورسعيد": { code: "EG-13", nameAr: "بورسعيد" },
  portsaid: { code: "EG-13", nameAr: "بورسعيد" },
  "دمياط": { code: "EG-14", nameAr: "دمياط" },
  damietta: { code: "EG-14", nameAr: "دمياط" },
  "south sinai": { code: "EG-26", nameAr: "جنوب سيناء" },
  "جنوب سيناء": { code: "EG-26", nameAr: "جنوب سيناء" },
  "سوهاج": { code: "EG-18", nameAr: "سوهاج" },
  sohag: { code: "EG-18", nameAr: "سوهاج" },
  "قنا": { code: "EG-20", nameAr: "قنا" },
  qena: { code: "EG-20", nameAr: "قنا" },
  "الأقصر": { code: "EG-22", nameAr: "الأقصر" },
  luxor: { code: "EG-22", nameAr: "الأقصر" },
  "الشرقية": { code: "EG-10", nameAr: "الشرقية" },
  "الشرقيه": { code: "EG-10", nameAr: "الشرقية" },
  sharqia: { code: "EG-10", nameAr: "الشرقية" },
  sharkia: { code: "EG-10", nameAr: "الشرقية" },
  "السويس": { code: "EG-12", nameAr: "السويس" },
  suez: { code: "EG-12", nameAr: "السويس" },
  "الساحل الشمالي": { code: "EG-03", nameAr: "الساحل الشمالي" },
};

/** Collapse Arabic spelling so «القاهرة/القاهره» and «بني/بنى سويف» match the same city. */
export function normalizeArabicCityKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/ة/g, "ه")
    .replace(/[أإآ]/g, "ا")
    .replace(/[ىئ]/g, "ي")
    .replace(/ؤ/g, "و");
}

function cityLookupCandidates(governorate: string) {
  const raw = governorate.trim();
  if (!raw) return [] as string[];
  const parts = raw.split(/\s*[-–—·,]\s*/).map((part) => part.trim()).filter(Boolean);
  const ordered = parts.length >= 2 ? [parts[parts.length - 1], parts[0], raw] : [raw];
  return [...new Set(ordered)];
}

function liveCityFromCode(value: string) {
  const compact = value.trim().toUpperCase().replace(/[\s_-]/g, "");
  const match = compact.match(/^EG(\d{1,2})$/);
  if (!match) return null;
  const code = `EG-${String(Number(match[1])).padStart(2, "0")}`;
  return BOSTA_LIVE_CITY_CODES[code] || null;
}

export function findBostaCity(governorate: string): { code: string; nameAr: string } | null {
  for (const candidate of cityLookupCandidates(governorate)) {
    const raw = candidate.trim().toLowerCase();
    if (!raw) continue;
    if (BOSTA_CITY_MAP[raw]) return BOSTA_CITY_MAP[raw];
    const live = liveCityFromCode(candidate);
    if (live) return live;
    const normalized = normalizeArabicCityKey(raw);
    for (const [key, value] of Object.entries(BOSTA_CITY_MAP)) {
      if (normalizeArabicCityKey(key) === normalized) return value;
      if (normalizeArabicCityKey(value.nameAr) === normalized) return value;
    }
  }
  return null;
}

export function mapGovernorateToBostaCity(governorate: string) {
  return findBostaCity(governorate);
}

export const BOSTA_STATUS_LABELS: Record<string, string> = {
  pending: "قيد الانتظار",
  created: "تم إنشاء البوليصة",
  pickup_requested: "في انتظار الاستلام",
  waiting_for_pickup: "في انتظار الاستلام",
  awaiting_pickup: "في انتظار الاستلام",
  waiting_for_route: "بانتظار خط السير",
  route_assigned: "اتحدد المندوب",
  picked_up: "المندوب استلم الشحنة",
  received_at_warehouse: "في مخزن بوسطة",
  in_transit: "في الطريق",
  out_for_delivery: "خرجت للتسليم",
  delivered: "تم التسليم للعميل",
  failed: "فشل التسليم",
  exception: "مشكلة في التسليم",
  cancelled: "ملغية",
  canceled: "ملغية",
  terminated: "ملغية",
  returned: "مرتجعة",
  returned_to_business: "رجعت للراسل",
  assigned: "معيّن لمندوب",
  "10": "في انتظار الاستلام",
  "20": "بانتظار خط السير",
  "21": "اتحدد المندوب",
  "24": "المندوب استلم الشحنة",
  "30": "في الطريق",
  "41": "خرجت للتسليم",
  "45": "تم التسليم للعميل",
  "46": "رجعت للراسل",
  "47": "مشكلة في التسليم",
  "48": "ملغية",
  "49": "ملغية",
};

export function normalizeBostaStatus(status: string | number | null | undefined) {
  return String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export function bostaStatusLocksEdits(status: string | null | undefined) {
  const key = normalizeBostaStatus(status);
  return /picked_up|received_at_warehouse|in_transit|out_for_delivery|delivered|returned|exception|cancel|terminated|^24$|^30$|^41$|^45$|^46$|^47$|^48$|^49$/.test(
    key,
  );
}

export function getBostaStatusLabelAr(status: string) {
  const key = normalizeBostaStatus(status);
  return BOSTA_STATUS_LABELS[key] || BOSTA_STATUS_LABELS[status] || status;
}

export type BostaTrackEvent = {
  status: string;
  label: string;
  place: string;
  at: string;
};

export const BOSTA_TRACK_STAGES = [
  "تم إنشاء البوليصة",
  "في انتظار الاستلام",
  "بانتظار خط السير",
  "اتحدد المندوب",
  "المندوب استلم الشحنة",
  "في الطريق",
  "خرجت للتسليم",
  "تم التسليم للعميل",
] as const;

const BOSTA_STAGE_STATUSES = [
  ["created", "pending"],
  ["10", "pickup_requested", "waiting_for_pickup", "awaiting_pickup"],
  ["20", "waiting_for_route"],
  ["21", "route_assigned", "assigned"],
  ["24", "picked_up", "received_at_warehouse"],
  ["30", "in_transit"],
  ["41", "out_for_delivery"],
  ["45", "delivered"],
];

const BOSTA_EXCEPTION_STATUSES = new Set([
  "46",
  "47",
  "48",
  "49",
  "returned",
  "returned_to_business",
  "exception",
  "failed",
  "cancelled",
  "canceled",
  "terminated",
]);

export function bostaTrackStageIndex(status: string | null | undefined) {
  const key = normalizeBostaStatus(status);
  if (!key) return -1;
  return BOSTA_STAGE_STATUSES.findIndex((group) => group.includes(key));
}

export function bostaStatusIsException(status: string | null | undefined) {
  return BOSTA_EXCEPTION_STATUSES.has(normalizeBostaStatus(status));
}

export function bostaTrackMarker(status: string | null | undefined, events: { status: string }[]) {
  const currentIndex = bostaTrackStageIndex(status);
  const exception = bostaStatusIsException(status);
  let reached = -1;
  for (const event of events) {
    if (bostaStatusIsException(event.status)) continue;
    const index = bostaTrackStageIndex(event.status);
    if (index > reached) reached = index;
  }
  if (!exception && currentIndex > reached) reached = currentIndex;
  return {
    exception,
    active: exception ? -1 : currentIndex >= 0 ? currentIndex : reached,
    reached: exception ? reached : currentIndex >= 0 ? currentIndex : reached,
  };
}
