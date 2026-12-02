"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { normalizeArabicCityKey } from "@/lib/shipping/bosta-zones";

type CityOption = { id: string; nameAr: string; nameEn: string };
type DistrictOption = {
  id: string;
  nameAr: string;
  nameEn: string;
  cityId: string;
  zoneId?: string;
  zoneName?: string;
};

export type BostaPlaceSelection = {
  governorate: string;
  area: string;
  cityId: string;
  districtId: string;
};

type Props = {
  governorate: string;
  area: string;
  cityId?: string;
  districtId?: string;
  disabled?: boolean;
  selectClassName?: string;
  onChange: (next: BostaPlaceSelection) => void;
};

function placeKey(value: string) {
  return normalizeArabicCityKey(String(value || ""));
}

function namesMatch(left: string, right: string) {
  const a = placeKey(left);
  const b = placeKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  return shorter.length >= 3 && longer.includes(shorter);
}

function labelMatchesQuery(label: string, query: string) {
  const q = placeKey(query);
  if (!q) return true;
  const key = placeKey(label);
  return key.includes(q) || q.includes(key);
}

/** Prefer a concrete district when a stored note still holds a zone id. */
function pickCanonicalDistrictInZone(candidates: DistrictOption[]): DistrictOption | null {
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  return (
    candidates.find((row) => {
      const key = placeKey(`${row.nameAr} ${row.nameEn}`);
      return key.includes("مدينهالعبورالجديده") || key.includes("newobourcity");
    }) ||
    candidates[0]
  );
}

function SearchableListBox<T extends { id: string }>({
  disabled,
  inputClassName,
  placeholder,
  query,
  onQueryChange,
  options,
  getLabel,
  getSubLabel,
  selectedId,
  emptyText,
  onPick,
}: {
  disabled?: boolean;
  inputClassName: string;
  placeholder: string;
  query: string;
  onQueryChange: (value: string) => void;
  options: T[];
  getLabel: (row: T) => string;
  getSubLabel?: (row: T) => string;
  selectedId: string;
  emptyText: string;
  onPick: (row: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onDoc(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div ref={rootRef} className="relative">
      <input
        type="text"
        disabled={disabled}
        value={query}
        placeholder={placeholder}
        className={inputClassName}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          onQueryChange(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          if (event.key === "Enter" && options[0]) {
            event.preventDefault();
            onPick(options[0]);
            setOpen(false);
          }
        }}
      />
      {open && !disabled ? (
        <div className="absolute z-30 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-[#E5E5E5] bg-white shadow-lg">
          {options.length === 0 ? (
            <p className="px-2.5 py-2 text-[11px] font-bold text-[#14213D]/70">{emptyText}</p>
          ) : (
            options.map((row) => {
              const label = getLabel(row);
              const sub = getSubLabel?.(row) || "";
              const active = row.id === selectedId;
              return (
                <button
                  key={row.id}
                  type="button"
                  className={`block w-full px-2.5 py-1.5 text-right text-xs font-bold ${
                    active ? "bg-[#FCA311]/20 text-[#14213D]" : "text-[#14213D] hover:bg-[#F5F5F0]"
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onPick(row);
                    setOpen(false);
                  }}
                >
                  <span className="block truncate">{label}</span>
                  {sub ? <span className="block truncate text-[10px] font-semibold text-[#14213D]/55">{sub}</span> : null}
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}

export function BostaPlaceSelect({
  governorate,
  area,
  cityId: cityIdProp,
  districtId: districtIdProp,
  disabled,
  selectClassName,
  onChange,
}: Props) {
  const [cities, setCities] = useState<CityOption[]>([]);
  const [districts, setDistricts] = useState<DistrictOption[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(true);
  const [districtsLoading, setDistrictsLoading] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [cityId, setCityId] = useState(cityIdProp || "");
  const [cityQuery, setCityQuery] = useState(governorate || "");
  const [areaQuery, setAreaQuery] = useState(area || "");
  const pendingAreaRef = useRef<string | null>(null);
  const skipAreaClearRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    setCityQuery(governorate || "");
  }, [governorate]);

  useEffect(() => {
    setAreaQuery(area || "");
  }, [area]);

  useEffect(() => {
    let cancelled = false;
    setCitiesLoading(true);
    fetch("/api/shipping/bosta/cities", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as {
          cities?: CityOption[];
          message?: string;
        } | null;
        if (cancelled) return;
        if (!response.ok) {
          setGeoError(data?.message || "تعذر تحميل المحافظات من بوسطة.");
          setCities([]);
          return;
        }
        setCities(data?.cities || []);
        setGeoError("");
      })
      .catch(() => {
        if (!cancelled) setGeoError("تعذر تحميل المحافظات من بوسطة.");
      })
      .finally(() => {
        if (!cancelled) setCitiesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (cityIdProp && cityIdProp !== cityId) {
      skipAreaClearRef.current = true;
      pendingAreaRef.current = area || null;
      setCityId(cityIdProp);
      return;
    }
    if (!cities.length) return;
    const wanted = placeKey(governorate);
    if (!wanted) {
      if (!cityIdProp) setCityId("");
      return;
    }
    const match =
      (cityIdProp ? cities.find((city) => city.id === cityIdProp) : null) ||
      cities.find((city) => namesMatch(city.nameAr, governorate) || namesMatch(city.nameEn, governorate));
    if (match) {
      if (cityId !== match.id) {
        skipAreaClearRef.current = true;
        pendingAreaRef.current = area || null;
        setCityId(match.id);
      }
      if (cityIdProp !== match.id || placeKey(governorate) !== placeKey(match.nameAr)) {
        onChangeRef.current({
          governorate: match.nameAr,
          area: area || "",
          cityId: match.id,
          districtId: districtIdProp || "",
        });
      }
    } else if (!cityIdProp) {
      setCityId("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cities, governorate, cityIdProp]);

  useEffect(() => {
    if (!cityId) {
      setDistricts([]);
      return;
    }
    let cancelled = false;
    const restoreArea = pendingAreaRef.current || (skipAreaClearRef.current ? area : null);
    setDistrictsLoading(true);
    fetch(`/api/shipping/bosta/districts?cityId=${encodeURIComponent(cityId)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as {
          districts?: DistrictOption[];
          message?: string;
        } | null;
        if (cancelled) return;
        if (!response.ok) {
          setGeoError(data?.message || "تعذر تحميل المناطق من بوسطة.");
          setDistricts([]);
          return;
        }
        const list = data?.districts || [];
        setDistricts(list);
        setGeoError("");
        const pending = restoreArea || pendingAreaRef.current;
        pendingAreaRef.current = null;
        skipAreaClearRef.current = false;
        const city = cities.find((row) => row.id === cityId);
        const exactById = districtIdProp ? list.find((district) => district.id === districtIdProp) : null;
        // Stale note: districtIdProp is actually a zone id — rewrite to a real district.
        const healedFromZone =
          !exactById && districtIdProp
            ? pickCanonicalDistrictInZone(list.filter((row) => row.zoneId === districtIdProp))
            : null;
        if (healedFromZone) {
          onChangeRef.current({
            governorate: city?.nameAr || governorate,
            area: healedFromZone.nameAr,
            cityId,
            districtId: healedFromZone.id,
          });
        } else if (pending) {
          const hit =
            exactById ||
            list.find(
              (district) =>
                namesMatch(district.nameAr, pending) ||
                namesMatch(district.nameEn, pending) ||
                namesMatch(String(district.zoneName || ""), pending),
            );
          if (hit) {
            // Prefer a concrete district under a matched zone name (not the zone id).
            const zonePeers = list.filter((row) => row.zoneId && row.zoneId === hit.zoneId);
            const preferred =
              zonePeers.length > 1 && namesMatch(String(hit.zoneName || ""), pending)
                ? pickCanonicalDistrictInZone(zonePeers) || hit
                : hit;
            if (!namesMatch(area, preferred.nameAr) || districtIdProp !== preferred.id || !districtIdProp) {
              onChangeRef.current({
                governorate: city?.nameAr || governorate,
                area: preferred.nameAr,
                cityId,
                districtId: preferred.id,
              });
            }
          }
        } else if (districtIdProp && !exactById && area) {
          // City already matched; still heal by area name when stored id is invalid.
          const hit = list.find(
            (district) =>
              namesMatch(district.nameAr, area) ||
              namesMatch(district.nameEn, area) ||
              namesMatch(String(district.zoneName || ""), area),
          );
          if (hit) {
            onChangeRef.current({
              governorate: city?.nameAr || governorate,
              area: hit.nameAr,
              cityId,
              districtId: hit.id,
            });
          }
        }
      })
      .catch(() => {
        if (!cancelled) setGeoError("تعذر تحميل المناطق من بوسطة.");
      })
      .finally(() => {
        if (!cancelled) setDistrictsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cityId]);

  // Heal stale zone ids even when cityId did not change (card reopen / prop sync).
  useEffect(() => {
    if (!cityId || !districtIdProp || !districts.length) return;
    if (districts.some((row) => row.id === districtIdProp)) return;
    const healed = pickCanonicalDistrictInZone(
      districts.filter((row) => row.zoneId === districtIdProp),
    );
    if (!healed) return;
    const city = cities.find((row) => row.id === cityId);
    onChangeRef.current({
      governorate: city?.nameAr || governorate,
      area: healed.nameAr,
      cityId,
      districtId: healed.id,
    });
  }, [cityId, cities, districtIdProp, districts, governorate]);

  const filteredCities = useMemo(() => {
    return cities.filter(
      (city) => labelMatchesQuery(city.nameAr, cityQuery) || labelMatchesQuery(city.nameEn, cityQuery),
    );
  }, [cities, cityQuery]);

  const filteredDistricts = useMemo(() => {
    return districts.filter(
      (district) =>
        labelMatchesQuery(district.nameAr, areaQuery) ||
        labelMatchesQuery(district.nameEn, areaQuery) ||
        labelMatchesQuery(String(district.zoneName || ""), areaQuery),
    );
  }, [areaQuery, districts]);

  const areaMatched = useMemo(() => {
    if (!area || !districts.length) return Boolean(!area);
    return districts.some(
      (district) =>
        district.id === districtIdProp ||
        namesMatch(district.nameAr, area) ||
        namesMatch(district.nameEn, area),
    );
  }, [area, districtIdProp, districts]);

  const selectCls =
    selectClassName ||
    "h-9 w-full rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311] disabled:opacity-60";

  return (
    <div className="grid gap-1">
      <SearchableListBox
        disabled={disabled || citiesLoading || !cities.length}
        inputClassName={selectCls}
        placeholder={citiesLoading ? "جاري تحميل المحافظات…" : "ابحثي أو اختاري المحافظة"}
        query={cityQuery}
        onQueryChange={setCityQuery}
        options={filteredCities}
        getLabel={(city) => city.nameAr}
        selectedId={cityId}
        emptyText="لا توجد محافظة بهذا الاسم"
        onPick={(city) => {
          pendingAreaRef.current = null;
          skipAreaClearRef.current = false;
          setCityId(city.id);
          setCityQuery(city.nameAr);
          setAreaQuery("");
          onChange({
            governorate: city.nameAr,
            area: "",
            cityId: city.id,
            districtId: "",
          });
        }}
      />
      <SearchableListBox
        disabled={disabled || !cityId || districtsLoading || !districts.length}
        inputClassName={selectCls}
        placeholder={
          !cityId
            ? "اختاري المحافظة أولًا"
            : districtsLoading
              ? "جاري تحميل المناطق…"
              : "ابحثي أو اختاري المنطقة"
        }
        query={areaQuery}
        onQueryChange={setAreaQuery}
        options={filteredDistricts}
        getLabel={(district) => district.nameAr}
        getSubLabel={(district) =>
          district.zoneName && !namesMatch(district.zoneName, district.nameAr)
            ? `ضمن: ${district.zoneName}`
            : ""
        }
        selectedId={districtIdProp || ""}
        emptyText="لا توجد منطقة بهذا الاسم"
        onPick={(district) => {
          const city = cities.find((row) => row.id === cityId);
          setAreaQuery(district.nameAr);
          onChange({
            governorate: city?.nameAr || governorate,
            area: district.nameAr,
            cityId,
            districtId: district.id,
          });
        }}
      />
      {geoError ? <p className="text-[10px] font-bold text-red-700">{geoError}</p> : null}
      {cityId && area && !areaMatched && !districtsLoading ? (
        <p className="text-[10px] font-bold text-amber-800">
          اكتبي للبحث واختاري منطقة من قائمة بوسطة (مثل أحياء العبور تحت القاهرة).
        </p>
      ) : null}
    </div>
  );
}
