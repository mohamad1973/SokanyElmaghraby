import { CampaignFaq } from "@/components/landing/campaign-faq";
import { HowItWorks } from "@/components/landing/how-it-works";
import { WalletPolicySection } from "@/components/landing/wallet-policy-section";
import { WhyGroupBuy } from "@/components/landing/why-group-buy";

export function CampaignLandingBlocks() {
  return (
    <>
      <WhyGroupBuy />
      <HowItWorks />
      <WalletPolicySection />
      <CampaignFaq />
    </>
  );
}
