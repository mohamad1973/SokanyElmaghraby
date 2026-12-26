import { redirect } from "next/navigation";

import { Link } from "@/i18n/navigation";
import { withLocalePrefix } from "@/i18n/path";
import type { AppLocale } from "@/i18n/routing";

import { AccountChangePasswordForm } from "@/components/account-change-password-form";
import { AccountLogoutButton } from "@/components/account-logout-button";
import { CancelOrderButton } from "@/components/cancel-order-button";
import { VisualEditableText } from "@/components/visual-editable-text";
import {
  calculateLoyaltySummary,
  getActiveOrder,
  getCustomerOrders,
  getCustomerSession,
  getOrderTimeline,
} from "@/lib/customer-account";
import { linkCustomerWallet } from "@/lib/customer-wallet";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { getBuyerWalletSnapshot } from "@/lib/group-buy/wallet";

import { BuyerWalletClient } from "../buyer/buyer-wallet-client";

export const metadata = {
  title: "حسابي",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default async function AccountPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getCustomerSession();
  const resolvedLocale = (locale === "en" ? "en" : "ar") as AppLocale;

  if (!session) {
    redirect(withLocalePrefix("/account/login", resolvedLocale));
  }

  const orders = await getCustomerOrders(session.customerId);
  const activeOrder = getActiveOrder(orders);
  const timeline = getOrderTimeline(activeOrder);
  const loyalty = calculateLoyaltySummary(orders);

  let walletBlock: {
    available: number;
    locked: number;
    ledger: Array<{
      id: string;
      kind: string;
      amount: number;
      availableAfter: number;
      lockedAfter: number;
      note: string | null;
      createdAt: string;
    }>;
    withdrawals: Array<{
      id: string;
      amount: number;
      method: string;
      destination: string;
      status: string;
      createdAt: string;
    }>;
    reservations: Array<{
      id: string;
      productName: string;
      quantity: number;
      depositAmount: number;
      status: string;
    }>;
  } | null = null;

  if (isDatabaseConfigured()) {
    try {
      const buyer = await linkCustomerWallet(session, { setSession: false });
      const prisma = getPrismaClient();
      if (buyer && prisma) {
        await ensureBuyerWalletSchema();
        const [snapshot, reservations] = await Promise.all([
          getBuyerWalletSnapshot(buyer.id),
          prisma.gbGroupBuyOrder.findMany({
            where: { buyerId: buyer.id },
            include: { submission: { select: { productName: true } } },
            orderBy: { createdAt: "desc" },
            take: 50,
          }),
        ]);
        walletBlock = {
          available: snapshot.wallet.availableBalance,
          locked: snapshot.wallet.lockedBalance,
          ledger: snapshot.ledger.map((row) => ({
            id: row.id,
            kind: row.kind,
            amount: row.amount,
            availableAfter: row.availableAfter,
            lockedAfter: row.lockedAfter,
            note: row.note,
            createdAt: row.createdAt.toISOString(),
          })),
          withdrawals: snapshot.withdrawals.map((row) => ({
            id: row.id,
            amount: row.amount,
            method: row.method,
            destination: row.destination,
            status: row.status,
            createdAt: row.createdAt.toISOString(),
          })),
          reservations: reservations.map((order) => ({
            id: order.id,
            productName: order.submission.productName,
            quantity: order.quantity,
            depositAmount: order.depositAmount,
            status: order.status,
          })),
        };
      }
    } catch {
      walletBlock = null;
    }
  }

  return (
    <div className="py-12">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold text-zinc-950">
              <VisualEditableText textKey="account.dashboard.title">حسابي</VisualEditableText>
            </h1>
            <p className="mt-2 text-sm text-zinc-600">{session.name} - {session.phone || session.email}</p>
          </div>
          <AccountLogoutButton />
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          <article className="rounded-[2rem] bg-zinc-950 p-6 text-white shadow-sm">
            <p className="text-sm font-bold text-brand-gold">
              <VisualEditableText textKey="account.dashboard.loyaltyTitle">محفظة الولاء</VisualEditableText>
            </p>
            <p className="mt-4 text-4xl font-bold">{loyalty.points.toLocaleString("ar-EG")} نقطة</p>
            <p className="mt-2 text-sm leading-7 text-zinc-300">
              <VisualEditableText textKey="account.dashboard.discountPrefix">قيمة خصم تقريبية:</VisualEditableText>{" "}
              {loyalty.discountValue.toLocaleString("ar-EG")}{" "}
              <VisualEditableText textKey="account.dashboard.currency">جنيه.</VisualEditableText>
            </p>
          </article>
          <article className="rounded-[2rem] bg-white p-6 shadow-sm">
            <p className="text-sm font-bold text-zinc-500">
              <VisualEditableText textKey="account.dashboard.completedTotal">إجمالي مشتريات مكتملة</VisualEditableText>
            </p>
            <p className="mt-4 text-3xl font-bold text-zinc-950">{loyalty.completedOrdersTotal.toLocaleString("ar-EG")} جنيه</p>
          </article>
          <article className="rounded-[2rem] bg-white p-6 shadow-sm">
            <p className="text-sm font-bold text-zinc-500">
              <VisualEditableText textKey="account.dashboard.orderCount">عدد الطلبات</VisualEditableText>
            </p>
            <p className="mt-4 text-3xl font-bold text-zinc-950">{orders.length.toLocaleString("ar-EG")}</p>
          </article>
        </div>

        {activeOrder ? (
          <section className="rounded-[2rem] bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold text-zinc-950">
                  <VisualEditableText textKey="account.dashboard.currentOrder">الطلب الحالي</VisualEditableText> #{activeOrder.number}
                </h2>
                <p className="mt-1 text-sm text-zinc-500">
                  <VisualEditableText textKey="account.dashboard.lastUpdate">آخر تحديث:</VisualEditableText>{" "}
                  {formatDate(activeOrder.dateCreated)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CancelOrderButton orderId={activeOrder.id} status={activeOrder.status} />
                <Link href={`/account/orders/${activeOrder.id}`} className="rounded-full bg-brand-gold px-5 py-3 text-sm font-bold text-black">
                  <VisualEditableText textKey="account.dashboard.orderDetails">تفاصيل الطلب</VisualEditableText>
                </Link>
              </div>
            </div>
            <div className="mt-8 grid gap-4 md:grid-cols-5">
              {timeline.map((step) => (
                <div key={step.id} className="relative rounded-2xl bg-zinc-50 p-4 text-center">
                  <div className={`mx-auto mb-3 h-4 w-4 rounded-full ${step.isActive ? "bg-brand-gold" : "bg-zinc-300"}`} />
                  <p className={`text-sm font-bold ${step.isActive ? "text-zinc-950" : "text-zinc-500"}`}>{step.label}</p>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="rounded-[2rem] bg-white p-8 text-center text-sm font-bold text-zinc-600 shadow-sm">
            <VisualEditableText textKey="account.dashboard.noOrders">لا توجد طلبات حتى الآن.</VisualEditableText>
          </section>
        )}

        {walletBlock ? (
          <>
            <BuyerWalletClient
              available={walletBlock.available}
              locked={walletBlock.locked}
              ledger={walletBlock.ledger}
              withdrawals={walletBlock.withdrawals}
              showLogout={false}
            />
            <section className="rounded-[2rem] bg-white p-6 shadow-sm">
              <h2 className="text-2xl font-bold text-zinc-950">حجوزات الشراء الجماعي</h2>
              <ul className="mt-4 space-y-3 text-sm">
                {walletBlock.reservations.length === 0 ? (
                  <li className="text-zinc-500">لا توجد حجوزات بعد.</li>
                ) : null}
                {walletBlock.reservations.map((order) => (
                  <li key={order.id} className="rounded-xl border border-black/5 p-3">
                    <p className="font-bold">{order.productName}</p>
                    <p className="text-zinc-600">
                      كمية {order.quantity} — عربون {order.depositAmount.toLocaleString("ar-EG")} ج.م — {order.status}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </>
        ) : null}

        <section className="rounded-[2rem] bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-bold text-zinc-950">تغيير كلمة المرور</h2>
          <p className="mt-2 text-sm text-zinc-600">
            غيّر كلمة المرور باستخدام الكلمة الحالية، أو عبر كود واتساب إذا نسيتها.
          </p>
          <AccountChangePasswordForm phone={session.phone || ""} />
        </section>

        <section className="rounded-[2rem] bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-bold text-zinc-950">
            <VisualEditableText textKey="account.dashboard.previousOrders">طلباتي السابقة</VisualEditableText>
          </h2>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[720px] text-right text-sm">
              <thead className="bg-zinc-50 text-zinc-500">
                <tr>
                  <th className="px-4 py-3"><VisualEditableText textKey="account.dashboard.table.orderNumber">رقم الطلب</VisualEditableText></th>
                  <th className="px-4 py-3"><VisualEditableText textKey="account.dashboard.table.date">التاريخ</VisualEditableText></th>
                  <th className="px-4 py-3"><VisualEditableText textKey="account.dashboard.table.status">الحالة</VisualEditableText></th>
                  <th className="px-4 py-3"><VisualEditableText textKey="account.dashboard.table.total">الإجمالي</VisualEditableText></th>
                  <th className="px-4 py-3"><VisualEditableText textKey="account.dashboard.table.points">النقاط</VisualEditableText></th>
                  <th className="px-4 py-3"><VisualEditableText textKey="account.dashboard.table.details">التفاصيل</VisualEditableText></th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const points = order.status === "completed" ? Math.floor(Number(order.total || 0) / 10) : 0;

                  return (
                    <tr key={order.id} className="border-b border-black/5">
                      <td className="px-4 py-4 font-bold">#{order.number}</td>
                      <td className="px-4 py-4">{formatDate(order.dateCreated)}</td>
                      <td className="px-4 py-4">{order.status}</td>
                      <td className="px-4 py-4">{order.total} {order.currency}</td>
                      <td className="px-4 py-4">{points.toLocaleString("ar-EG")}</td>
                      <td className="px-4 py-4">
                        <Link href={`/account/orders/${order.id}`} className="font-bold text-zinc-950 underline">
                          <VisualEditableText textKey="account.dashboard.table.view">عرض</VisualEditableText>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
