"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function AdminGroupBuyActions({
  id,
  canApprove,
  canDecide,
  canHide,
  publishedOnStore,
  orderCount = 0,
  reservedQuantity = 0,
  isCatalog = false,
}: {
  id: string;
  canApprove: boolean;
  canDecide?: boolean;
  canHide?: boolean;
  publishedOnStore?: boolean;
  orderCount?: number;
  reservedQuantity?: number;
  isCatalog?: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [revisionNote, setRevisionNote] = useState("");

  async function run(action: "approve" | "reject" | "needs_revision") {
    if (action === "needs_revision" && !revisionNote.trim()) {
      setMessage("اكتب ملاحظة التعديل.");
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/group-buy/submissions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          adminNote: action === "needs_revision" ? revisionNote.trim() : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        wooError?: string | null;
        message?: string;
      };
      if (!res.ok) {
        setMessage(data.message || "فشل الطلب");
      } else if (data.wooError) {
        setMessage(`تمت الموافقة — تحذير Woo: ${data.wooError}`);
      } else if (action === "needs_revision") {
        setMessage("تم طلب التعديل من الفيندور.");
        setRevisionNote("");
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  async function hideFromStore() {
    if (!window.confirm("إلغاء الصنف وإخفاؤه من الشراء الجماعي؟ الحجوزات الحالية تفضل للمراجعة.")) {
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/group-buy/submissions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "hide" }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "فشل الإلغاء");
      } else {
        setMessage("تم إلغاء الصنف وإخفاؤه من الموقع.");
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  async function deleteSubmission() {
    const reservationNote =
      orderCount > 0 || reservedQuantity > 0
        ? ` يوجد ${orderCount} حجز وكمية محجوزة ${reservedQuantity}، والحذف سيشمل الحجوزات المرتبطة.`
        : "";
    const confirmed = publishedOnStore
      ? window.confirm(
          `تحذير: هذا الصنف منشور على الموقع. سيتم الحذف من الموقع والداشبورد.${reservationNote} هل توافق على الحذف؟`,
        )
      : window.confirm(
          `حذف هذا الصنف من الداشبورد؟ الصنف غير منشور على الموقع.${reservationNote}`,
        );
    if (!confirmed) {
      return;
    }

    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/group-buy/submissions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete" }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "فشل الحذف");
      } else {
        setMessage("تم حذف الصنف.");
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  const deleteButton = (
    <button
      type="button"
      disabled={loading}
      onClick={() => void deleteSubmission()}
      className="rounded-md bg-red-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
    >
      حذف نهائي
    </button>
  );

  async function decide(action: "EXTEND" | "EXECUTE" | "CANCEL") {
    if (action === "EXECUTE" && !window.confirm("تنفيذ الصفقة بالحالة الحالية؟")) {
      return;
    }
    if (action === "CANCEL" && !window.confirm("إنهاء الصفقة دون تنفيذ؟")) {
      return;
    }

    setLoading(true);
    setMessage(null);
    try {
      const body = action === "EXTEND" ? { action, days: 7 } : { action };
      const res = await fetch(`/api/admin/group-buy/submissions/${id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "فشل القرار");
      } else {
        setMessage(data.message || "تم");
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  if (canDecide) {
    return (
      <div className="flex flex-col items-end gap-2">
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void decide("EXTEND")}
            className="rounded-md border border-black/10 px-3 py-2 text-xs font-bold disabled:opacity-50"
          >
            تمديد 7 أيام
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void decide("EXECUTE")}
            className="rounded-md bg-brand-gold px-3 py-2 text-xs font-bold text-black disabled:opacity-50"
          >
            تنفيذ
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void decide("CANCEL")}
            className="rounded-md border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"
          >
            إلغاء
          </button>
          {canHide ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void hideFromStore()}
              className="rounded-md border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"
            >
              إلغاء من الموقع
            </button>
          ) : null}
          {deleteButton}
        </div>
        {!isCatalog ? (
          <a href={`/campaign/offer/${id}`} className="text-xs font-bold text-zinc-600 underline">
            فتح الحملة
          </a>
        ) : null}
        {message ? <p className="max-w-xs text-xs text-amber-800">{message}</p> : null}
      </div>
    );
  }

  if (!canApprove) {
    return (
      <div className="flex flex-col items-end gap-2">
        {!isCatalog ? (
          <a
            href={`/campaign/offer/${id}`}
            className="rounded-md border border-black/10 px-3 py-2 text-xs font-bold"
          >
            فتح الحملة
          </a>
        ) : null}
        {canHide ? (
          <button
            type="button"
            disabled={loading}
            onClick={() => void hideFromStore()}
            className="rounded-md border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"
          >
            إلغاء من الموقع
          </button>
        ) : null}
        {deleteButton}
        {message ? <p className="max-w-xs text-xs text-amber-800">{message}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex w-full max-w-sm flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={loading}
          onClick={() => void run("approve")}
          className="rounded-md bg-brand-gold px-3 py-2 text-xs font-bold text-black disabled:opacity-50"
        >
          موافقة + نشر Woo
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => void run("reject")}
          className="rounded-md border border-black/10 px-3 py-2 text-xs font-bold disabled:opacity-50"
        >
          رفض
        </button>
      </div>
      <textarea
        value={revisionNote}
        onChange={(e) => setRevisionNote(e.target.value)}
        rows={2}
        placeholder="ملاحظة طلب التعديل للفيندور"
        className="w-full rounded-md border border-black/10 px-2 py-1.5 text-xs"
      />
      <button
        type="button"
        disabled={loading}
        onClick={() => void run("needs_revision")}
        className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 disabled:opacity-50"
      >
        طلب تعديل
      </button>
      {deleteButton}
      {message ? <p className="max-w-xs text-xs text-amber-800">{message}</p> : null}
    </div>
  );
}

export function AdminVendorPendingActions({ id }: { id: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function run(action: "approve" | "reject") {
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/group-buy/vendors/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setMessage(data.message || "فشل الطلب");
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <button
        type="button"
        disabled={loading}
        onClick={() => void run("approve")}
        className="rounded-md bg-brand-gold px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50"
      >
        موافقة فيندور
      </button>
      <button
        type="button"
        disabled={loading}
        onClick={() => void run("reject")}
        className="rounded-md border border-black/10 px-3 py-1.5 text-xs font-bold disabled:opacity-50"
      >
        رفض
      </button>
      {message ? <p className="w-full text-xs text-amber-800">{message}</p> : null}
    </div>
  );
}
