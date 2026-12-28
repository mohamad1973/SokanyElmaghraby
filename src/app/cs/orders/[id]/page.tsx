import { notFound, redirect } from "next/navigation";

import { techNoteForConfirmation } from "@/lib/cs/bosta-return-lifecycle";
import { getCsConfirmation, parseOrderTotalDelta, resolveCsViewer, serializeDepositAmount } from "@/lib/cs/confirmations";
import { getPrismaClient } from "@/lib/db";
import { getCsCarrierByCode } from "@/lib/cs/sokany-waybill";
import { usesSokanyWaybillPrint } from "@/lib/cs/sokany-waybill-types";
import { temimaIssueCollectByConfirmation } from "@/lib/cs/temima-balance";
import { temimaShippingFeeText } from "@/lib/cs/temima-shipping-fee";
import { isTemimaConfirmationOnFrozenSheet } from "@/lib/cs/temima-sheet-edits";
import { requireCsSession } from "@/lib/session-guards";

import { CsCallSheet, HomeConfirmCallSheet } from "./call-sheet";

type Props = { params: Promise<{ id: string }> };

async function hasReturnChildrenOf(parentId: number) {
  const prisma = getPrismaClient();
  if (!prisma || parentId <= 0) return false;
  const rows = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT 1 AS n FROM CsOrderConfirmation
     WHERE parentConfirmationId = ?
       AND (fulfillmentKind IN ('return', 'exchange')
            OR customerSnapshot LIKE '%"fulfillmentKind":"return"%'
            OR customerSnapshot LIKE '%"fulfillmentKind":"exchange"%')
     LIMIT 1`,
    parentId,
  );
  return rows.length > 0;
}

export default async function CsOrderPage({ params }: Props) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");

  // Schema bootstrap runs via resolveCsViewer / other CS entrypoints — skip duplicate ensure here.
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) notFound();

  const confirmation = await getCsConfirmation(numericId);
  if (!confirmation) notFound();
  if (viewer.isHomeConfirmOnly && confirmation.assignedAgentId !== session.user.csAgentId) {
    notFound();
  }

  const snapshot = (confirmation.customerSnapshot || null) as Parameters<typeof CsCallSheet>[0]["snapshot"];
  const row = confirmation as {
    trackingNumber?: string | null;
    waybillPrinted?: boolean | null;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositPayMethod?: string | null;
    depositFromNumber?: string | null;
    depositInstapayName?: string | null;
    depositToPhone?: string | null;
    depositToMethod?: string | null;
    depositPaidAt?: Date | null;
    depositProofUrl?: string | null;
    depositApprovalStatus?: string | null;
    discountApprovalStatus?: string | null;
    postCancelInvoice?: string | null;
    postCancelSystemNo?: string | null;
    postCancelRefundPaid?: boolean | null;
    postCancelAt?: Date | null;
    bostaStatus?: string | null;
    bostaShippingFee?: unknown;
    bostaSyncedAt?: Date | null;
    bostaSyncError?: string | null;
    confirmedAt?: Date | null;
    confirmationEditedAt?: Date | null;
    orderTotalDelta?: unknown;
    fulfillmentKind?: string | null;
    parentConfirmationId?: number | null;
  };
  const bostaFee = row.bostaShippingFee == null ? null : Number(row.bostaShippingFee);
  const maintenanceTechNote = await techNoteForConfirmation(confirmation.id);
  const carrier = await getCsCarrierByCode(String(confirmation.shippingCompany || ""));
  const sokanyWaybill = usesSokanyWaybillPrint(
    confirmation.shippingCompany,
    carrier?.waybillProvider === "sokany",
  );
  const fulfillmentKind =
    row.fulfillmentKind === "return" || row.fulfillmentKind === "exchange"
      ? row.fulfillmentKind
      : String(snapshot?.fulfillmentKind || "").trim() === "return" ||
          String(snapshot?.fulfillmentKind || "").trim() === "exchange"
        ? (String(snapshot?.fulfillmentKind).trim() as "return" | "exchange")
        : null;
  const parentConfirmationId =
    row.parentConfirmationId && row.parentConfirmationId > 0 ? row.parentConfirmationId : null;
  const hasReturnChildren = !fulfillmentKind && !parentConfirmationId ? await hasReturnChildrenOf(confirmation.id) : false;
  const temimaSheet =
    confirmation.shippingCompany === "sayed_temima"
      ? await isTemimaConfirmationOnFrozenSheet(confirmation.id)
      : { frozen: false, dayYmd: null as string | null };
  const temimaShip =
    confirmation.shippingCompany === "sayed_temima"
      ? (await temimaIssueCollectByConfirmation([confirmation.id])).get(confirmation.id)
      : null;
  const orderShippingLabel =
    confirmation.shippingCompany === "sayed_temima" ? temimaShippingFeeText(Boolean(temimaShip?.isLarge), temimaShip?.shippingCount || 1) : null;

  if (viewer.isHomeConfirmOnly) {
    return (
      <HomeConfirmCallSheet
        confirmationId={confirmation.id}
        status={confirmation.status}
        snapshot={snapshot}
        failReason={confirmation.failReason}
        trackingNumber={row.trackingNumber || snapshot?.trackingNumber || null}
        initialAnswers={confirmation.answers.map((a) => ({
          itemKey: a.itemKey,
          confirmed: a.confirmed,
          value: a.value,
          note: a.note,
        }))}
      />
    );
  }

  return (
    <CsCallSheet
      confirmationId={confirmation.id}
      status={confirmation.status}
      snapshot={snapshot}
      maintenanceTechNote={maintenanceTechNote}
      shippingCompany={confirmation.shippingCompany}
      temimaShippingLabel={orderShippingLabel}
      sokanyWaybill={sokanyWaybill}
      trackingNumber={row.trackingNumber || snapshot?.trackingNumber || null}
      bostaStatus={row.bostaStatus || null}
      bostaShippingFee={Number.isFinite(bostaFee) ? bostaFee : null}
      bostaSyncedAt={row.bostaSyncedAt ? row.bostaSyncedAt.toISOString() : null}
      bostaSyncError={row.bostaSyncError || null}
      waybillPrinted={Boolean(row.waybillPrinted)}
      depositAmount={serializeDepositAmount(row.depositAmount)}
      depositPaid={Boolean(row.depositPaid)}
      depositPayMethod={row.depositPayMethod || null}
      depositFromNumber={row.depositFromNumber || null}
      depositInstapayName={row.depositInstapayName || null}
      depositToPhone={row.depositToPhone || null}
      depositToMethod={row.depositToMethod || null}
      depositPaidAt={row.depositPaidAt ? row.depositPaidAt.toISOString() : null}
      depositProofUrl={row.depositProofUrl || null}
      depositApprovalStatus={row.depositApprovalStatus || null}
      discountApprovalStatus={row.discountApprovalStatus || null}
      postCancel={{
        invoice: row.postCancelInvoice === "after" ? "after" : row.postCancelInvoice === "before" ? "before" : "",
        systemNo: row.postCancelSystemNo || null,
        refundPaid: Boolean(row.postCancelRefundPaid),
        at: row.postCancelAt ? row.postCancelAt.toISOString() : null,
      }}
      followUp={{
        handedToCarrier: Boolean(confirmation.handedToCarrier),
        deliveredToCustomer: Boolean(confirmation.deliveredToCustomer),
        customerFollowUp: Boolean(confirmation.customerFollowUp),
      }}
      confirmedAt={row.confirmedAt ? row.confirmedAt.toISOString() : null}
      confirmationEditedAt={row.confirmationEditedAt ? row.confirmationEditedAt.toISOString() : null}
      orderTotalDelta={parseOrderTotalDelta(row.orderTotalDelta)}
      canApproveItems={viewer.isAdmin}
      canEditSavedInfo={viewer.isAdmin}
      temimaSheetFrozen={temimaSheet.frozen}
      fulfillmentKind={fulfillmentKind}
      parentConfirmationId={parentConfirmationId}
      hasReturnChildren={hasReturnChildren}
      initialAnswers={confirmation.answers.map((a) => ({
        itemKey: a.itemKey,
        confirmed: a.confirmed,
        value: a.value,
        note: a.note,
      }))}
    />
  );
}
