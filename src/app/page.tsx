import { redirect } from "next/navigation";

/** Fallback when proxy does not run: send `/` → `/ar`. */
export default function RootPage() {
  redirect("/ar");
}
