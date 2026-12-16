export function normalizePhone(input: string | null | undefined): string {
  let d = (input ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("8")) d = "7" + d.slice(1);
  if (d.length === 10 && d.startsWith("9")) d = "7" + d;
  return d;
}

export function formatPhone(p: string | null | undefined): string {
  const d = normalizePhone(p);
  if (d.length === 11 && d.startsWith("7")) return "+7 " + d.slice(1, 4) + " " + d.slice(4, 7) + "-" + d.slice(7, 9) + "-" + d.slice(9);
  return p ?? "";
}

export function normalizePassport(input: string | null | undefined): string {
  return (input ?? "").toUpperCase().replace(/[^0-9A-ZА-ЯЁ]/g, "");
}

export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

export function waLink(phone: string, text: string): string {
  return "https://wa.me/" + normalizePhone(phone) + "?text=" + encodeURIComponent(text);
}
