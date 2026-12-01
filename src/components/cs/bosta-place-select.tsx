"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type CityOption = { id: string; nameAr: string; nameEn: string };
type DistrictOption = { id: string; nameAr: string; nameEn: string; cityId: string };

type Props = {
  governorate: string;
  area: string;
  disabled?: boolean;
  selectClassName?: string;
  onGovernorateChange: (governorate: string) => void;
  onAreaChange: (area: string) => void;
};

function normalizeKey(value: string) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function BostaPlaceSelect({
  governorate,
  area,
  disabled,
  selectClassName,
  onGovernorateChange,
  onAreaChange,
}: Props) {
  const [cities, setCities] = useState<CityOption[]>([]);
  const [districts, setDistricts] = useState<DistrictOption[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(true);
  const [districtsLoading, setDistrictsLoading] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [cityId, setCityId] = useState("");
  const pendingAreaRef = useRef<string | null>(null);
  const skipAreaClearRef = useRef(false);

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
    if (!cities.length) return;
    const wanted = normalizeKey(governorate);
    if (!wanted) {
      setCityId("");
      return;
    }
    const match =
      cities.find((city) => normalizeKey(city.nameAr) === wanted) ||
      cities.find((city) => normalizeKey(city.nameEn) === wanted);
    if (match) {
      if (cityId !== match.id) {
        skipAreaClearRef.current = true;
        pendingAreaRef.current = area || null;
        setCityId(match.id);
      }
    } else {
      setCityId("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync cityId from external governorate name
  }, [cities, governorate]);

  useEffect(() => {
    if (!cityId) {
      setDistricts([]);
      return;
    }
    let cancelled = false;
    const restoreArea = pendingAreaRef.current || (skipAreaClearRef.current ? area : null);
    setDistrictsLoading(true);
    if (!skipAreaClearRef.current && !pendingAreaRef.current) {
      // city changed by user — area cleared in onChange
    }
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
        if (pending) {
          const hit = list.find(
            (district) =>
              normalizeKey(district.nameAr) === normalizeKey(pending) ||
              normalizeKey(district.nameEn) === normalizeKey(pending),
          );
          if (hit && normalizeKey(area) !== normalizeKey(hit.nameAr)) {
            onAreaChange(hit.nameAr);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload districts when cityId changes
  }, [cityId]);

  const governorateMatched = useMemo(() => {
    const wanted = normalizeKey(governorate);
    if (!wanted || !cities.length) return Boolean(!wanted);
    return cities.some(
      (city) => normalizeKey(city.nameAr) === wanted || normalizeKey(city.nameEn) === wanted,
    );
  }, [cities, governorate]);

  const areaMatched = useMemo(() => {
    const wanted = normalizeKey(area);
    if (!wanted || !districts.length) return Boolean(!wanted);
    return districts.some(
      (district) =>
        normalizeKey(district.nameAr) === wanted || normalizeKey(district.nameEn) === wanted,
    );
  }, [area, districts]);

  const selectCls =
    selectClassName ||
    "h-9 w-full rounded-lg border border-[#E5E5E5] bg-[#F5F5F0] px-2.5 text-xs font-bold text-[#14213D] outline-none focus:border-[#FCA311] disabled:opacity-60";

  return (
    <div className="grid gap-1">
      <select
        disabled={disabled || citiesLoading || !cities.length}
        value={cityId}
        className={selectCls}
        onChange={(event) => {
          const nextId = event.target.value;
          const selected = cities.find((city) => city.id === nextId);
          pendingAreaRef.current = null;
          skipAreaClearRef.current = false;
          setCityId(nextId);
          onGovernorateChange(selected?.nameAr || "");
          onAreaChange("");
        }}
      >
        <option value="">{citiesLoading ? "جاري تحميل المحافظات…" : "اختاري المحافظة"}</option>
        {governorate && !governorateMatched ? (
          <option value="" disabled>
            غير متطابق: {governorate} — اختاري من القائمة
          </option>
        ) : null}
        {cities.map((city) => (
          <option key={city.id} value={city.id}>
            {city.nameAr}
          </option>
        ))}
      </select>
      <select
        disabled={disabled || !cityId || districtsLoading || !districts.length}
        value={areaMatched ? area : ""}
        className={selectCls}
        onChange={(event) => onAreaChange(event.target.value)}
      >
        <option value="">
          {!cityId
            ? "اختاري المحافظة أولًا"
            : districtsLoading
              ? "جاري تحميل المناطق…"
              : "اختاري المنطقة"}
        </option>
        {area && !areaMatched && cityId && !districtsLoading ? (
          <option value="" disabled>
            غير متطابق: {area} — اختاري من القائمة
          </option>
        ) : null}
        {districts.map((district) => (
          <option key={district.id} value={district.nameAr}>
            {district.nameAr}
          </option>
        ))}
      </select>
      {geoError ? <p className="text-[10px] font-bold text-red-700">{geoError}</p> : null}
    </div>
  );
}
