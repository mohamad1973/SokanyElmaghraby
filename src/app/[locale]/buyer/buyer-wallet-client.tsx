"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "@/i18n/navigation";

type LedgerRow = {
  id: string;
  kind: string;
  amount: number;
  availableAfter: number;
  lockedAfter: number;
  note: string | null;
  createdAt: string;
};

type WithdrawalRow = {
  id: string;
  amount: number;
  method: string;
  destination: string;
  status: string;
  createdAt: string;
};

const kindLabel: Record<string, string> = {
  DEPOSIT_LOCK: "قفل عربون",
  DEPOSIT_UNLOCK: "فك عربون",
  DEPOSIT_APPLIED: "عربون محتسب على الطلب",
  SPEND: "دفع من الوالت",
  SPEND_REFUND: "إرجاع دفع والِت",
  WITHDRAW_HOLD: "حجز سحب",
  WITHDRAW_PAID: "سحب محوَّل",
  WITHDRAW_REJECT: "سحب مرفوض",
  AFFILIATE_CREDIT: "عمولة ترشيح",
};

export function BuyerWalletClient({
  available,
  locked,
  ledger,
  withdrawals,
  showLogout = true,
}: {
  available: number;
  locked: number;
  ledger: LedgerRow[];
  withdrawals: WithdrawalRow[];
  showLogout?: boolean;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("instapay");
  const [destination, setDestination] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function logout() {
    await fetch("/api/buyer/logout", { method: "POST" });
    router.push("/account/login");
    router.refresh();
  }

  async function withdraw(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/buyer/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(amount),
          method,
          destination,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "تعذر طلب السحب");
        return;
      }
      setMessage(data.message || "تم تسجيل الطلب");
      setAmount("");
      router.refresh();
    } catch {
      setMessage("خطأ في الاتصال");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {showLogout ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-full border border-black/10 px-4 py-2 text-sm font-bold"
          >
            خروج
          </button>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <article className="rounded-[2rem] bg-zinc-950 p-6 text-white">
          <p className="text-sm font-bold text-brand-gold">الرصيد المتاح</p>
          <p className="mt-3 text-4xl font-bold">{available.toLocaleString("ar-EG")} ج.م</p>
          <p className="mt-2 text-sm text-zinc-300">يمكن صرفه على عربون حجز أو طلب سحب.</p>
        </article>
        <article className="rounded-[2rem] bg-white p-6 shadow-sm">
          <p className="text-sm font-bold text-zinc-500">الرصيد المقفول</p>
          <p className="mt-3 text-4xl font-bold text-zinc-950">{locked.toLocaleString("ar-EG")} ج.م</p>
          <p className="mt-2 text-sm text-zinc-600">عربون حجوزات مؤكدة حتى نهاية الحملة أو الإلغاء/الفشل.</p>
        </article>
      </div>

      <form onSubmit={withdraw} className="space-y-3 rounded-[2rem] bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold">طلب سحب</h2>
        <p className="text-sm text-zinc-600">السحب من الرصيد المتاح فقط. الأدمن يحوّل بعد المراجعة.</p>
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          type="number"
          min={1}
          step="0.01"
          required
          placeholder="المبلغ"
          className="w-full rounded-2xl border border-black/10 px-4 py-3"
        />
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          className="w-full rounded-2xl border border-black/10 px-4 py-3"
        >
          <option value="instapay">إنستا باي</option>
          <option value="vodafone">فودافون كاش</option>
        </select>
        <input
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          required
          placeholder="رقم أو حساب التحويل"
          className="w-full rounded-2xl border border-black/10 px-4 py-3"
        />
        {message ? <p className="text-sm font-bold text-amber-900">{message}</p> : null}
        <button
          type="submit"
          disabled={busy || available <= 0}
          className="rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black disabled:opacity-50"
        >
          {busy ? "جاري الإرسال..." : "إرسال طلب السحب"}
        </button>
      </form>

      <section className="rounded-[2rem] bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold">طلبات السحب</h2>
        <ul className="mt-4 space-y-2 text-sm">
          {withdrawals.length === 0 ? <li className="text-zinc-500">لا يوجد.</li> : null}
          {withdrawals.map((row) => (
            <li key={row.id} className="rounded-xl border border-black/5 p-3">
              {row.amount.toLocaleString("ar-EG")} ج.م — {row.method} — {row.status}
              <span className="mt-1 block text-xs text-zinc-500" dir="ltr">
                {row.destination}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-[2rem] bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold">سجل الوالت</h2>
        <ul className="mt-4 space-y-2 text-sm">
          {ledger.length === 0 ? <li className="text-zinc-500">لا توجد حركات بعد.</li> : null}
          {ledger.map((row) => (
            <li key={row.id} className="rounded-xl border border-black/5 p-3">
              <p className="font-bold">
                {kindLabel[row.kind] || row.kind} — {row.amount.toLocaleString("ar-EG")} ج.م
              </p>
              <p className="text-xs text-zinc-500">
                متاح {row.availableAfter.toLocaleString("ar-EG")} · مقفول {row.lockedAfter.toLocaleString("ar-EG")}
              </p>
              {row.note ? <p className="mt-1 text-xs text-zinc-600">{row.note}</p> : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
