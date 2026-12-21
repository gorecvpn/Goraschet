import { requireUser } from "@/lib/auth";
import { AboutView } from "@/components/views/AboutView";

export const metadata = { title: "О приложении" };

export default async function AboutPage() {
  await requireUser();
  return <AboutView />;
}
