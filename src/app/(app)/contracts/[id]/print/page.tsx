import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { renderContract } from "@/lib/contractTemplate";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Печать договора" };

export default async function PrintContract({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const c = await prisma.contract.findFirst({ where: { id, ...contractScope(u) }, include: { client: true, schedule: { orderBy: { index: "asc" } } } });
  if (!c) notFound();
  const text = renderContract(u.org.contractTemplate, {
    ...c, number: u.org.contractPrefix + c.number, company: u.org.name,
    guarantors: (c.guarantors as { fullName: string; phone: string; relation?: string }[]) ?? [],
  });
  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap gap-2"><a href={"/api/contracts/" + c.id + "/pdf"} className="btn">Скачать PDF договора</a><PrintButton /><Link href={"/contracts/" + c.id} className="btn-sec">Назад</Link>{u.role === "OWNER" && <Link href="/settings#template" className="btn-sec">Свой шаблон</Link>}</div>
      <article className="mx-auto max-w-3xl whitespace-pre-wrap rounded-2xl bg-white p-8 font-serif text-[13px] leading-relaxed text-black shadow-sm print:p-0 print:shadow-none">{text}</article>
    </div>
  );
}
