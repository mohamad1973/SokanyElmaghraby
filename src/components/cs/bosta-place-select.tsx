"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { normalizeArabicCityKey } from "@/lib/shipping/bosta-zones";

type CityOption = { id: string; nameAr: string; nameEn: string };
type DistrictOption = { id: string; nameAr: string; nameEn: string; cityId: string };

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
  const pendingAreaRef = useRef<string | null>(null);
  const skipAreaClearRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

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
      // Always persist catalog city id (and canonical Arabic name) into answers/notes.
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
        if (pending) {
          const hit =
            (districtIdProp ? list.find((district) => district.id === districtIdProp) : null) ||
            list.find(
              (district) => namesMatch(district.nameAr, pending) || namesMatch(district.nameEn, pending),
            );
          if (hit) {
            const city = cities.find((row) => row.id === cityId);
            if (
              !namesMatch(area, hit.nameAr) ||
              districtIdProp !== hit.id ||
              !districtIdProp
            ) {
              onChangeRef.current({
                governorate: city?.nameAr || governorate,
                area: hit.nameAr,
                cityId,
                districtId: hit.id,
              });
            }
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

  const governorateMatched = useMemo(() => {
    const wanted = placeKey(governorate);
    if (!wanted || !cities.length) return Boolean(!wanted);
    return cities.some(
      (city) =>
        city.id === cityId || namesMatch(city.nameAr, governorate) || namesMatch(city.nameEn, governorate),
    );
  }, [cities, cityId, governorate]);

  const areaMatched = useMemo(() => {
    const wanted = placeKey(area);
    if (!wanted || !districts.length) return Boolean(!wanted);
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
          onChange({
            governorate: selected?.nameAr || "",
            area: "",
            cityId: nextId,
            districtId: "",
          });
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
        value={
          areaMatched
            ? districts.find((d) => d.id === districtIdProp)?.id ||
              districts.find((d) => namesMatch(d.nameAr, area) || namesMatch(d.nameEn, area))?.id ||
              ""
            : ""
        }
        className={selectCls}
        onChange={(event) => {
          const nextDistrictId = event.target.value;
          const selected = districts.find((district) => district.id === nextDistrictId);
          const city = cities.find((row) => row.id === cityId);
          onChange({
            governorate: city?.nameAr || governorate,
            area: selected?.nameAr || "",
            cityId,
            districtId: selected?.id || "",
          });
        }}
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
          <option key={district.id} value={district.id}>
            {district.nameAr}
          </option>
        ))}
      </select>
      {geoError ? <p className="text-[10px] font-bold text-red-700">{geoError}</p> : null}
      {cityId && area && !areaMatched && !districtsLoading ? (
        <p className="text-[10px] font-bold text-amber-800">
          المنطقة مش ضمن قائمة المدينة دي عند بوسطة — اختاري منطقة من القائمة أو غيّري المحافظة.
        </p>
      ) : null}
    </div>
  );
}
