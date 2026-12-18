import { getBuyerSession } from "@/lib/buyer-account";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { getBuyerWalletSnapshot } from "@/lib/group-buy/wallet";
import { Link, redirect } from "@/i18n/navigation";

import { BuyerWalletClient } from "./buyer-wallet-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "حساب مشتري توليانو",
};

export default async function BuyerAccountPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getBuyerSession();
  if (!session) {
    redirect({ href: "/buyer/login", locale });
    return null;
  }

  if (!isDatabaseConfigured()) {
    return <p className="p-8 text-sm">DATABASE_URL غير مضبوط.</p>;
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return <p className="p-8 text-sm">تعذر الاتصال بقاعدة البيانات.</p>;
  }

  await ensureBuyerWalletSchema();

  const [snapshot, orders] = await Promise.all([
    getBuyerWalletSnapshot(session.userId),
    prisma.gbGroupBuyOrder.findMany({
      where: { buyerId: session.userId },
      include: { submission: { select: { productName: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  return (
    <div className="py-12" dir="rtl">
      <div className="mx-auto grid max-w-5xl gap-8 px-4 sm:px-6 lg:px-8">
        <div>
          <p className="text-sm font-bold text-brand-gold">Tooliano</p>
          <h1 className="mt-2 text-4xl font-bold text-zinc-950">حسابي</h1>
          <p className="mt-2 text-sm text-zinc-600">
            {session.displayName} — <span dir="ltr">{session.phone}</span>
          </p>
        </div>

        <BuyerWalletClient
          available={snapshot.wallet.availableBalance}
          locked={snapshot.wallet.lockedBalance}
          ledger={snapshot.ledger.map((row) => ({
            id: row.id,
            kind: row.kind,
            amount: row.amount,
            availableAfter: row.availableAfter,
            lockedAfter: row.lockedAfter,
            note: row.note,
            createdAt: row.createdAt.toISOString(),
          }))}
          withdrawals={snapshot.withdrawals.map((row) => ({
            id: row.id,
            amount: row.amount,
            method: row.method,
            destination: row.destination,
            status: row.status,
            createdAt: row.createdAt.toISOString(),
          }))}
        />

        <section className="rounded-[2rem] bg-white p-6 shadow-sm">
          <h2 className="text-xl font-bold">حجوزاتي</h2>
          <ul className="mt-4 space-y-3 text-sm">
            {orders.length === 0 ? <li className="text-zinc-500">لا توجد حجوزات بعد.</li> : null}
            {orders.map((order) => (
              <li key={order.id} className="rounded-xl border border-black/5 p-3">
                <p className="font-bold">{order.submission.productName}</p>
                <p className="text-zinc-600">
                  كمية {order.quantity} — عربون {order.depositAmount.toLocaleString("ar-EG")} ج.م — {order.status}
                </p>
                <p className="text-xs text-zinc-500" dir="ltr">
                  {order.id}
                </p>
              </li>
            ))}
          </ul>
          <Link href="/" className="mt-4 inline-flex text-sm font-bold underline">
            العودة للمتجر
          </Link>
        </section>
      </div>
    </div>
  );
}
