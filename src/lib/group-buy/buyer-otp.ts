import "server-only";

import { requestOtp, verifyOtp, type OtpPurpose } from "@/lib/whatsapp-otp";

export async function requestBuyerOtp(phone: string) {
  const primary = await requestOtp(phone, "gb_verify");
  if (primary.ok) {
    return { ...primary, purpose: "gb_verify" as OtpPurpose };
  }

  // Production plugin may still lack gb_verify; admin_reset accepts any valid phone.
  if (primary.status === "user_not_found" || primary.status === "request_failed") {
    const fallback = await requestOtp(phone, "admin_reset");
    if (fallback.ok) {
      return { ...fallback, purpose: "admin_reset" as OtpPurpose };
    }
    return fallback;
  }

  return primary;
}

export async function verifyBuyerOtp(phone: string, otp: string, purpose?: string) {
  const resolved: OtpPurpose = purpose === "admin_reset" ? "admin_reset" : "gb_verify";
  try {
    return await verifyOtp(phone, otp, resolved);
  } catch (error) {
    if (resolved === "gb_verify") {
      return verifyOtp(phone, otp, "admin_reset");
    }
    throw error;
  }
}
