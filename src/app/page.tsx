import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const u = await getCurrentUser();
  if (u) redirect("/dashboard");
  redirect("/login");
}
