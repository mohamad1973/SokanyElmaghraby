import { redirect } from "next/navigation";

export default async function CsSettlementPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const params = (await searchParams) || {};
  if (params.tab === "returns") redirect("/cs/settlement/returns");
  redirect("/cs/settlement/temima-balance");
}
