import { VERIFICATION_LABEL, VERIFICATION_TONE, normalizeVerificationStatus } from "@/lib/passport";
import { Badge } from "@/components/ui";

/** Статус верификации по паспорту + миниатюры двух сторон (для админки и биржи). Фото отдаются только через защищённый API. */
export function PassportVerificationInfo({
  personId,
  status,
  note,
  verifiedAt,
  sides,
  showThumbs = true,
}: {
  personId: string;
  status: string | null | undefined;
  note?: string | null;
  verifiedAt?: Date | null;
  sides: string[];
  showThumbs?: boolean;
}) {
  const st = normalizeVerificationStatus(status);
  const hasMain = sides.includes("MAIN");
  const hasReg = sides.includes("REGISTRATION");
  const count = (hasMain ? 1 : 0) + (hasReg ? 1 : 0);
  const items = [
    { slug: "main", label: "Главная страница", has: hasMain },
    { slug: "registration", label: "Прописка", has: hasReg },
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={VERIFICATION_TONE[st]}>{VERIFICATION_LABEL[st]}</Badge>
        <span className="muted text-xs">Фото паспорта: {count}/2</span>
        {st === "VERIFIED" && verifiedAt && (
          <span className="muted text-xs">· {verifiedAt.toLocaleDateString("ru-RU")}</span>
        )}
      </div>
      {st === "REJECTED" && note && <div className="text-xs text-rose-700 dark:text-rose-300">Причина: {note}</div>}
      {showThumbs && count > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {items.map((it) =>
            it.has ? (
              <a
                key={it.slug}
                href={"/api/p2p/passport/" + personId + "/" + it.slug}
                target="_blank"
                rel="noopener noreferrer"
                className="block min-w-0 overflow-hidden rounded-xl border border-[#0f2d1e]/10 bg-[#f4faf6] dark:border-emerald-400/10 dark:bg-[#0f1c16]"
                title={it.label + " — открыть в полном размере"}
              >
                <img
                  src={"/api/p2p/passport/" + personId + "/" + it.slug}
                  alt={"Паспорт: " + it.label.toLowerCase()}
                  className="h-24 w-full object-contain sm:h-28"
                  loading="lazy"
                />
                <div className="muted px-2 py-1 text-center text-[11px]">{it.label} ↗</div>
              </a>
            ) : (
              <div
                key={it.slug}
                className="muted flex h-24 min-w-0 items-center justify-center rounded-xl border border-dashed border-[#0f2d1e]/15 px-2 text-center text-[11px] sm:h-28 dark:border-emerald-400/15"
              >
                {it.label}: не загружено
              </div>
            ),
          )}
        </div>
      )}
      {showThumbs && count === 0 && <div className="muted text-xs">Фото паспорта не загружены.</div>}
    </div>
  );
}
