"use client";

import { useCallback, useEffect, useState } from "react";

import { buildWhatsAppUrl } from "@/lib/whatsapp-link";

type Tab = "gb" | "customers" | "drivers" | "staff";

type StaffRow = {
  id: string;
  typeLabel: string;
  username: string;
  email: string;
  note: string;
};

type GbRow = {
  id: string;
  username: string;
  role: string;
  phone: string | null;
  email: string | null;
  storeEmail?: string | null;
  knownPassword?: string | null;
  disabled: boolean;
  createdAt: string;
  vendorStatus: string | null;
  companyName: string | null;
  contactName: string | null;
};

type CustomerRow = {
  id: number;
  email: string;
  username: string;
  name: string;
  phone: string;
  role: string;
  knownPassword?: string | null;
};

type DriverRow = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  isActive: boolean;
  knownPassword?: string | null;
};

const roleLabel: Record<string, string> = {
  VENDOR: "فيندور",
  BUYER: "مشتري شراء جماعي",
  ADMIN: "أدمن شراء جماعي",
  customer: "عميل",
  administrator: "أدمن ووردبريس",
  shop_manager: "مدير متجر ووردبريس",
  editor: "محرر ووردبريس",
};

async function copyText(value: string) {
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand("copy");
  document.body.removeChild(area);
  if (copied) return true;

  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function KnownPasswordView({
  password,
  phone,
}: {
  password?: string | null;
  phone?: string | null;
}) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!password) {
    return (
      <p className="text-xs text-zinc-500">
        الباسورد غير محفوظ. الحسابات القديمة مشفّرة ومش بتترجع. عيّن باسورد جديد عشان يظهر هنا.
      </p>
    );
  }

  const whatsappHref = phone
    ? buildWhatsAppUrl(phone, `كلمة مرور حسابك في توليانو: ${password}`)
    : "";

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-zinc-600">الباسورد الحالي:</span>
      <code className="rounded bg-zinc-100 px-2 py-1" dir="ltr">
        {visible ? password : "••••••••"}
      </code>
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded border border-black/15 px-2 py-1"
        aria-label={visible ? "إخفاء الباسورد" : "إظهار الباسورد"}
        title={visible ? "إخفاء" : "إظهار"}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3 3l18 18" />
            <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
            <path d="M9.9 5.1A10.5 10.5 0 0 1 12 5c5 0 9.3 3.1 11 7.5a11.7 11.7 0 0 1-4 5.1" />
            <path d="M6.1 6.1A11.7 11.7 0 0 0 1 12.5C2.7 16.9 7 20 12 20c1.4 0 2.7-.3 3.9-.7" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M1 12.5C2.7 8.1 7 5 12 5s9.3 3.1 11 7.5C21.3 16.9 17 20 12 20S2.7 16.9 1 12.5Z" />
            <circle cx="12" cy="12.5" r="3" />
          </svg>
        )}
        <span>{visible ? "إخفاء" : "عين"}</span>
      </button>
      <button
        type="button"
        className="rounded border border-black/15 px-2 py-1"
        onClick={async () => {
          setCopied(await copyText(password));
        }}
      >
        {copied ? "تم النسخ" : "نسخ"}
      </button>
      {whatsappHref ? (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noreferrer"
          className="rounded border border-emerald-600 px-2 py-1 text-emerald-800"
        >
          واتساب
        </a>
      ) : null}
    </div>
  );
}

function PasswordBox({
  onSave,
  busy,
  minLength = 8,
}: {
  onSave: (password: string) => Promise<void>;
  busy: boolean;
  minLength?: number;
}) {
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="كلمة مرور جديدة"
          className="rounded border border-black/15 px-2 py-1 text-sm"
          dir="ltr"
        />
        <button
          type="button"
          disabled={busy || password.length < minLength}
          onClick={async () => {
            setMsg("");
            try {
              await onSave(password);
              setPassword("");
              setMsg("تم حفظ الباسورد الجديد");
            } catch (error) {
              setMsg(error instanceof Error ? error.message : "فشل");
            }
          }}
          className="rounded bg-brand-navy px-3 py-1 text-xs font-bold text-white disabled:opacity-40"
        >
          حفظ باسورد جديد
        </button>
        {msg ? <span className="text-xs text-zinc-600">{msg}</span> : null}
      </div>
      <p className="text-[11px] text-zinc-500">تعيين أو ريسيت هنا نفس الفعل: حفظ باسورد جديد بدل القديم.</p>
    </div>
  );
}

function StoreAdminPasswordForm({ busy }: { busy: boolean }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);

  async function onSave() {
    setMsg("");
    if (newPassword.length < 8) {
      setMsg("كلمة المرور الجديدة لازم 8 حروف على الأقل.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setMsg("التأكيد غير مطابق.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "staff",
          id: "store-admin",
          currentPassword,
          newPassword,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "فشل التحديث");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMsg("تم تغيير كلمة مرور أدمن المتجر. استخدمها في الدخول القادم.");
    } catch (error) {
      setMsg(error instanceof Error ? error.message : "فشل");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-md border border-amber-200 bg-amber-50/50 p-3" dir="rtl">
      <p className="text-xs font-bold text-amber-950">تغيير كلمة مرور أدمن المتجر</p>
      <input
        type="password"
        value={currentPassword}
        onChange={(e) => setCurrentPassword(e.target.value)}
        placeholder="كلمة المرور الحالية"
        className="w-full rounded border border-black/15 bg-white px-2 py-1.5 text-sm"
        dir="ltr"
      />
      <input
        type="password"
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
        placeholder="كلمة المرور الجديدة (8+)"
        className="w-full rounded border border-black/15 bg-white px-2 py-1.5 text-sm"
        dir="ltr"
      />
      <input
        type="password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        placeholder="تأكيد كلمة المرور الجديدة"
        className="w-full rounded border border-black/15 bg-white px-2 py-1.5 text-sm"
        dir="ltr"
      />
      <button
        type="button"
        disabled={busy || saving}
        onClick={() => void onSave()}
        className="rounded bg-brand-navy px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
      >
        {saving ? "جاري الحفظ…" : "حفظ كلمة المرور الجديدة"}
      </button>
      {msg ? <p className="text-xs text-zinc-700">{msg}</p> : null}
    </div>
  );
}

export function AdminUsersClient() {
  const [tab, setTab] = useState<Tab>("gb");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [gbUsers, setGbUsers] = useState<GbRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [drivers, setDrivers] = useState<DriverRow[]>([]);

  const load = useCallback(async (active: Tab, q = "") => {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({ tab: active });
      if (active === "customers" && q.trim()) params.set("search", q.trim());
      const res = await fetch(`/api/admin/users?${params.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as {
        message?: string;
        staff?: StaffRow[];
        users?: GbRow[];
        customers?: CustomerRow[];
        drivers?: DriverRow[];
        ok?: boolean;
      };
      if (!res.ok || data.ok === false) {
        throw new Error(data.message || "فشل التحميل");
      }
      if (active === "staff") setStaff(data.staff || []);
      if (active === "gb") setGbUsers(data.users || []);
      if (active === "customers") setCustomers(data.customers || []);
      if (active === "drivers") setDrivers(data.drivers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل التحميل");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(tab, search);
  }, [load, tab]);

  async function patch(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as { ok?: boolean; message?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.message || "فشل التحديث");
    }
    await load(tab, search);
  }

  async function removeAccount(kind: "gb" | "customer" | "driver", id: string | number, label: string) {
    const ok = window.confirm(
      `حذف نهائي لـ «${label}»؟\nسيتم مسح الحساب من قاعدة البيانات/المتجر ولا يمكن التراجع.`,
    );
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "فشل الحذف");
      }
      await load(tab, search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل الحذف");
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "gb", label: "فيندور / شراء جماعي" },
    { id: "customers", label: "عملاء المتجر" },
    { id: "drivers", label: "المندوبين" },
    { id: "staff", label: "أدمن / محرر" },
  ];

  return (
    <div className="space-y-6" dir="rtl">
      <div>
        <h1 className="text-3xl font-bold">المستخدمون</h1>
        <p className="mt-2 text-sm text-zinc-600">
          عرض النوع، تعطيل/موافقة الفيندور، وتعيين أو إعادة تعيين كلمة المرور. بدون أي علاقة بخدمة العملاء.
        </p>
        <p className="mt-2 text-xs leading-6 text-zinc-500">
          حفظ باسورد جديد يستبدل القديم سواء الحساب جديد أو صاحبه نسيه. التعطيل يقفل الدخول والحساب يفضل موجود ويتفعّل تاني.
          الحذف يمسح الحساب نهائيًا ومش بيرجع. الباسورد المحفوظ أو باسورد المشتري الافتراضي يظهر بزر العين ويمكن نسخه. الحسابات القديمة اللي مفيش لها نسخة محفوظة تحتاج تعيين باسورد جديد.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-full px-4 py-2 text-sm font-bold ${
              tab === item.id ? "bg-brand-gold text-black" : "bg-white text-brand-navy border border-black/10"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "customers" ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load("customers", search);
          }}
        >
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم / الإيميل / اليوزر / الموبايل"
            className="min-w-[220px] flex-1 rounded border border-black/15 px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded bg-brand-navy px-4 py-2 text-sm font-bold text-white">
            بحث
          </button>
        </form>
      ) : null}

      {error ? <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
      {busy ? <p className="text-sm text-zinc-500">جاري التحميل…</p> : null}

      {tab === "staff" ? (
        <section className="divide-y rounded-md border border-black/10 bg-white">
          {staff.map((row) => (
            <div key={row.id} className="space-y-2 p-4 text-sm">
              <p className="font-bold">
                {row.typeLabel} — <span dir="ltr">{row.username}</span>
              </p>
              <p dir="ltr" className="text-zinc-600">
                {row.email}
              </p>
              <p className="text-zinc-600">{row.note}</p>
              {row.id === "store-admin" ? <StoreAdminPasswordForm busy={busy} /> : null}
            </div>
          ))}
        </section>
      ) : null}

      {tab === "gb" ? (
        <section className="divide-y rounded-md border border-black/10 bg-white">
          {gbUsers.length === 0 && !busy ? <p className="p-4 text-sm text-zinc-500">لا يوجد مستخدمون.</p> : null}
          {gbUsers.map((user) => (
            <div key={user.id} className="grid gap-3 p-4 lg:grid-cols-[1fr_auto]">
              <div className="space-y-1 text-sm">
                <p className="font-bold">
                  @{user.username}{" "}
                  <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs">{roleLabel[user.role] || user.role}</span>
                  {user.disabled ? <span className="mr-2 text-xs text-red-700">معطّل</span> : null}
                </p>
                <p className="text-zinc-600">
                  {user.companyName || user.contactName || "—"} — {user.phone || "بدون هاتف"} —{" "}
                  <span dir="ltr">{user.storeEmail || user.email || "—"}</span>
                </p>
                {user.storeEmail ? (
                  <p className="text-xs text-zinc-500">
                    إيميل دخول المتجر: <span dir="ltr">{user.storeEmail}</span>
                  </p>
                ) : null}
                {user.vendorStatus ? (
                  <p className="text-xs text-zinc-500">حالة الفيندور: {user.vendorStatus}</p>
                ) : null}
              </div>
              <div className="space-y-2">
                <KnownPasswordView password={user.knownPassword} phone={user.phone} />
                <PasswordBox
                  busy={busy}
                  onSave={async (password) => {
                    await patch({ kind: "gb", id: user.id, password });
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded border border-black/15 px-2 py-1 text-xs"
                    onClick={() => void patch({ kind: "gb", id: user.id, disabled: !user.disabled })}
                  >
                    {user.disabled ? "تفعيل" : "تعطيل"}
                  </button>
                  <span className="self-center text-[11px] text-zinc-500">التعطيل يقفل الدخول من غير مسح الحساب</span>
                  {user.vendorStatus ? (
                    <>
                      <button
                        type="button"
                        className="rounded border border-emerald-600 px-2 py-1 text-xs text-emerald-800"
                        onClick={() => void patch({ kind: "gb", id: user.id, vendorStatus: "APPROVED" })}
                      >
                        موافقة فيندور
                      </button>
                      <button
                        type="button"
                        className="rounded border border-red-500 px-2 py-1 text-xs text-red-700"
                        onClick={() => void patch({ kind: "gb", id: user.id, vendorStatus: "REJECTED" })}
                      >
                        رفض فيندور
                      </button>
                    </>
                  ) : null}
                  <select
                    className="rounded border border-black/15 px-2 py-1 text-xs"
                    value={user.role}
                    onChange={(e) => void patch({ kind: "gb", id: user.id, role: e.target.value })}
                  >
                    <option value="VENDOR">فيندور</option>
                    <option value="BUYER">مشتري</option>
                    <option value="ADMIN">أدمن GB</option>
                  </select>
                  <button
                    type="button"
                    className="rounded border border-red-600 bg-red-50 px-2 py-1 text-xs font-bold text-red-800"
                    disabled={busy}
                    onClick={() =>
                      void removeAccount("gb", user.id, user.companyName || user.username)
                    }
                  >
                    حذف
                  </button>
                </div>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {tab === "customers" ? (
        <section className="divide-y rounded-md border border-black/10 bg-white">
          {customers.length === 0 && !busy ? <p className="p-4 text-sm text-zinc-500">لا يوجد عملاء.</p> : null}
          {customers.map((customer) => (
            <div key={customer.id} className="grid gap-3 p-4 lg:grid-cols-[1fr_auto]">
              <div className="text-sm">
                <p className="font-bold">
                  {customer.name}{" "}
                  <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs">
                    {roleLabel[customer.role] || customer.role}
                  </span>
                </p>
                <p dir="ltr" className="text-zinc-600">
                  {customer.email} / @{customer.username}
                </p>
                {customer.phone ? (
                  <p dir="ltr" className="text-zinc-600">
                    {customer.phone}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <KnownPasswordView password={customer.knownPassword} phone={customer.phone} />
                <PasswordBox
                  busy={busy}
                  onSave={async (password) => {
                    await patch({ kind: "customer", id: customer.id, password });
                  }}
                />
                <button
                  type="button"
                  className="rounded border border-red-600 bg-red-50 px-2 py-1 text-xs font-bold text-red-800"
                  disabled={busy}
                  onClick={() => void removeAccount("customer", customer.id, customer.name || customer.email)}
                >
                  حذف
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {tab === "drivers" ? (
        <section className="divide-y rounded-md border border-black/10 bg-white">
          {drivers.length === 0 && !busy ? <p className="p-4 text-sm text-zinc-500">لا يوجد مندوبين.</p> : null}
          {drivers.map((driver) => (
            <div key={driver.id} className="grid gap-3 p-4 lg:grid-cols-[1fr_auto]">
              <div className="text-sm">
                <p className="font-bold">
                  {driver.name} {driver.isActive ? "" : "(معطّل)"}
                </p>
                <p dir="ltr">{driver.phone}</p>
                {driver.email ? (
                  <p dir="ltr" className="text-zinc-600">
                    {driver.email}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <KnownPasswordView password={driver.knownPassword} phone={driver.phone} />
                <PasswordBox
                  busy={busy}
                  minLength={6}
                  onSave={async (password) => {
                    await patch({ kind: "driver", id: driver.id, password });
                  }}
                />
                <button
                  type="button"
                  className="rounded border border-black/15 px-2 py-1 text-xs"
                  onClick={() => void patch({ kind: "driver", id: driver.id, isActive: !driver.isActive })}
                >
                  {driver.isActive ? "تعطيل" : "تفعيل"}
                </button>
                <p className="text-[11px] text-zinc-500">التعطيل يوقف المندوب والحساب يفضل موجود. الحذف يمسحه نهائيًا.</p>
                <button
                  type="button"
                  className="rounded border border-red-600 bg-red-50 px-2 py-1 text-xs font-bold text-red-800"
                  disabled={busy}
                  onClick={() => void removeAccount("driver", driver.id, driver.name || driver.phone)}
                >
                  حذف
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
