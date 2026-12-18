import "server-only";

import { getPrismaClient } from "@/lib/db";
import {
  GB_WALLET_LEDGER,
  GB_WALLET_WITHDRAWAL_STATUS,
} from "@/lib/group-buy/constants";

function money(value: number) {
  return Math.round(Number(value || 0) * 100) / 100;
}

async function getOrCreateWallet(userId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  return prisma.gbWallet.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

async function hasLedger(orderId: string, kind: string) {
  const prisma = getPrismaClient();
  if (!prisma) return false;
  const row = await prisma.gbWalletLedger.findFirst({
    where: { orderId, kind },
    select: { id: true },
  });
  return Boolean(row);
}

async function applyWalletDelta(input: {
  userId: string;
  kind: string;
  amount: number;
  availableDelta: number;
  lockedDelta: number;
  orderId?: string | null;
  withdrawalId?: string | null;
  note?: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  return prisma.$transaction(async (tx) => {
    const wallet = await tx.gbWallet.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId },
      update: {},
    });

    const available = money(wallet.availableBalance + input.availableDelta);
    const locked = money(wallet.lockedBalance + input.lockedDelta);

    if (available < -0.001 || locked < -0.001) {
      throw new Error("رصيد الوالت غير كافٍ.");
    }

    const updated = await tx.gbWallet.update({
      where: { id: wallet.id },
      data: {
        availableBalance: Math.max(0, available),
        lockedBalance: Math.max(0, locked),
      },
    });

    await tx.gbWalletLedger.create({
      data: {
        walletId: wallet.id,
        userId: input.userId,
        orderId: input.orderId || null,
        withdrawalId: input.withdrawalId || null,
        kind: input.kind,
        amount: money(input.amount),
        availableAfter: updated.availableBalance,
        lockedAfter: updated.lockedBalance,
        note: input.note || null,
      },
    });

    return updated;
  });
}

export async function getBuyerWalletSnapshot(userId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const wallet = await getOrCreateWallet(userId);
  const [ledger, withdrawals] = await Promise.all([
    prisma.gbWalletLedger.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.gbWalletWithdrawal.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  return { wallet, ledger, withdrawals };
}

export async function lockDepositForOrder(orderId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id: orderId },
    select: { id: true, buyerId: true, depositAmount: true },
  });
  if (!order) return;

  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_LOCK)) return;
  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_APPLIED)) return;
  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_UNLOCK)) return;

  const amount = money(order.depositAmount);
  if (amount <= 0) return;

  await applyWalletDelta({
    userId: order.buyerId,
    kind: GB_WALLET_LEDGER.DEPOSIT_LOCK,
    amount,
    availableDelta: 0,
    lockedDelta: amount,
    orderId: order.id,
    note: `قفل عربون الحجز ${order.id}`,
  });
}

export async function unlockDepositForOrder(orderId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id: orderId },
    select: { id: true, buyerId: true, depositAmount: true },
  });
  if (!order) return;

  if (!(await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_LOCK))) return;
  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_UNLOCK)) return;
  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_APPLIED)) return;

  const amount = money(order.depositAmount);
  if (amount <= 0) return;

  await applyWalletDelta({
    userId: order.buyerId,
    kind: GB_WALLET_LEDGER.DEPOSIT_UNLOCK,
    amount,
    availableDelta: amount,
    lockedDelta: -amount,
    orderId: order.id,
    note: `فك قفل عربون الحجز ${order.id}`,
  });
}

export async function applyDepositForOrder(orderId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id: orderId },
    select: { id: true, buyerId: true, depositAmount: true },
  });
  if (!order) return;

  if (!(await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_LOCK))) {
    await lockDepositForOrder(order.id);
  }
  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_APPLIED)) return;
  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_UNLOCK)) return;

  const amount = money(order.depositAmount);
  if (amount <= 0) return;

  await applyWalletDelta({
    userId: order.buyerId,
    kind: GB_WALLET_LEDGER.DEPOSIT_APPLIED,
    amount,
    availableDelta: 0,
    lockedDelta: -amount,
    orderId: order.id,
    note: `احتساب عربون الحجز ${order.id} على الطلب`,
  });
}

export async function spendAvailableForOrder(orderId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id: orderId },
    select: { id: true, buyerId: true, depositAmount: true, depositPaidViaWallet: true },
  });
  if (!order) throw new Error("الحجز غير موجود.");
  if (order.depositPaidViaWallet || (await hasLedger(order.id, GB_WALLET_LEDGER.SPEND))) {
    return;
  }

  const amount = money(order.depositAmount);
  const wallet = await getOrCreateWallet(order.buyerId);
  if (wallet.availableBalance + 0.001 < amount) {
    throw new Error("الرصيد المتاح في الوالت لا يكفي لدفع العربون.");
  }

  await applyWalletDelta({
    userId: order.buyerId,
    kind: GB_WALLET_LEDGER.SPEND,
    amount,
    availableDelta: -amount,
    lockedDelta: 0,
    orderId: order.id,
    note: `دفع عربون الحجز ${order.id} من الوالت`,
  });

  await prisma.gbGroupBuyOrder.update({
    where: { id: order.id },
    data: { depositPaidViaWallet: true, paymentRef: "wallet" },
  });
}

export async function refundSpendForOrder(orderId: string) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id: orderId },
    select: { id: true, buyerId: true, depositAmount: true, depositPaidViaWallet: true },
  });
  if (!order) return;
  if (!(await hasLedger(order.id, GB_WALLET_LEDGER.SPEND))) return;
  if (await hasLedger(order.id, GB_WALLET_LEDGER.SPEND_REFUND)) return;
  if (await hasLedger(order.id, GB_WALLET_LEDGER.DEPOSIT_LOCK)) return;

  const amount = money(order.depositAmount);
  await applyWalletDelta({
    userId: order.buyerId,
    kind: GB_WALLET_LEDGER.SPEND_REFUND,
    amount,
    availableDelta: amount,
    lockedDelta: 0,
    orderId: order.id,
    note: `إرجاع عربون الحجز ${order.id} إلى الوالت`,
  });

  await prisma.gbGroupBuyOrder.update({
    where: { id: order.id },
    data: { depositPaidViaWallet: false },
  });
}

export async function requestWalletWithdrawal(input: {
  userId: string;
  amount: number;
  method: string;
  destination: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const amount = money(input.amount);
  const method = String(input.method || "").trim().toLowerCase();
  const destination = String(input.destination || "").trim();

  if (amount <= 0) throw new Error("أدخل مبلغ سحب صحيح.");
  if (!["instapay", "vodafone"].includes(method)) {
    throw new Error("اختر إنستا باي أو فودافون كاش.");
  }
  if (destination.length < 6) throw new Error("أدخل رقم أو حساب التحويل.");

  const wallet = await getOrCreateWallet(input.userId);
  if (wallet.availableBalance + 0.001 < amount) {
    throw new Error("الرصيد المتاح لا يكفي لهذا السحب.");
  }

  const withdrawal = await prisma.gbWalletWithdrawal.create({
    data: {
      userId: input.userId,
      amount,
      method,
      destination,
      status: GB_WALLET_WITHDRAWAL_STATUS.PENDING,
    },
  });

  try {
    await applyWalletDelta({
      userId: input.userId,
      kind: GB_WALLET_LEDGER.WITHDRAW_HOLD,
      amount,
      availableDelta: -amount,
      lockedDelta: 0,
      withdrawalId: withdrawal.id,
      note: `طلب سحب ${withdrawal.id}`,
    });
  } catch (error) {
    await prisma.gbWalletWithdrawal.delete({ where: { id: withdrawal.id } }).catch(() => undefined);
    throw error;
  }

  return withdrawal;
}

export async function reviewWalletWithdrawal(input: {
  withdrawalId: string;
  action: "paid" | "reject";
  adminNote?: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) throw new Error("تعذر الاتصال بقاعدة البيانات.");

  const withdrawal = await prisma.gbWalletWithdrawal.findUnique({
    where: { id: input.withdrawalId },
  });
  if (!withdrawal) throw new Error("طلب السحب غير موجود.");
  if (withdrawal.status !== GB_WALLET_WITHDRAWAL_STATUS.PENDING) {
    throw new Error("طلب السحب تمت مراجعته مسبقاً.");
  }

  if (input.action === "paid") {
    await prisma.gbWalletWithdrawal.update({
      where: { id: withdrawal.id },
      data: {
        status: GB_WALLET_WITHDRAWAL_STATUS.PAID,
        adminNote: input.adminNote || null,
        reviewedAt: new Date(),
      },
    });
    await prisma.gbWalletLedger.create({
      data: {
        walletId: (await getOrCreateWallet(withdrawal.userId)).id,
        userId: withdrawal.userId,
        withdrawalId: withdrawal.id,
        kind: GB_WALLET_LEDGER.WITHDRAW_PAID,
        amount: withdrawal.amount,
        availableAfter: (await getOrCreateWallet(withdrawal.userId)).availableBalance,
        lockedAfter: (await getOrCreateWallet(withdrawal.userId)).lockedBalance,
        note: input.adminNote || `تم تحويل السحب ${withdrawal.id}`,
      },
    });
    return;
  }

  await applyWalletDelta({
    userId: withdrawal.userId,
    kind: GB_WALLET_LEDGER.WITHDRAW_REJECT,
    amount: withdrawal.amount,
    availableDelta: withdrawal.amount,
    lockedDelta: 0,
    withdrawalId: withdrawal.id,
    note: input.adminNote || `رفض السحب ${withdrawal.id}`,
  });

  await prisma.gbWalletWithdrawal.update({
    where: { id: withdrawal.id },
    data: {
      status: GB_WALLET_WITHDRAWAL_STATUS.REJECTED,
      adminNote: input.adminNote || null,
      reviewedAt: new Date(),
    },
  });
}
