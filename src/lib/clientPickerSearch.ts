/**
 * Поиск клиента по ФИО (без учёта регистра, кириллица) или по цифрам телефона
 * (формат не важен: 8/7, пробелы, скобки, дефисы).
 */
export function filterClientsForPicker<T extends { name: string; phone: string }>(clients: T[], query: string): T[] {
  const raw = query.trim();
  if (!raw) return clients;
  const s = raw.toLocaleLowerCase("ru-RU").replace(/ё/g, "е");
  const digits = raw.replace(/\D/g, "");
  const phoneLike = /^[\d\s+\-()]+$/.test(raw);
  const norm = (d: string) => (d.startsWith("8") ? "7" + d.slice(1) : d);
  return clients.filter((c) => {
    const name = c.name.toLocaleLowerCase("ru-RU").replace(/ё/g, "е");
    if (name.includes(s)) return true;
    if (digits && (phoneLike || digits.length >= 3)) {
      const cd = norm(c.phone.replace(/\D/g, ""));
      const qd = norm(digits);
      if (cd.includes(qd) || cd.includes(digits)) return true;
    }
    return false;
  });
}
