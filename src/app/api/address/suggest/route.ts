import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

interface NominatimAddress {
  state?: string;
  region?: string;
  county?: string;
  city?: string;
  town?: string;
  village?: string;
  hamlet?: string;
  suburb?: string;
  road?: string;
  house_number?: string;
}

interface NominatimRow {
  display_name?: string;
  address?: NominatimAddress;
}

function formatRussianSuggestion(row: NominatimRow): {
  label: string;
  region: string;
  street: string;
  house: string;
} | null {
  const a = row.address;
  if (!a) {
    const label = (row.display_name ?? "").trim();
    return label ? { label, region: label, street: "", house: "" } : null;
  }
  const regionParts: string[] = [];
  const state = a.state || a.region;
  const place = a.city || a.town || a.village || a.hamlet;
  if (state) regionParts.push(state);
  if (a.county && a.county !== place && a.county !== state) regionParts.push(a.county);
  if (place && place !== state) regionParts.push(place);

  const region = regionParts.join(", ");
  const street = a.road || a.suburb || "";
  const house = a.house_number || "";

  const parts: string[] = [];
  if (region) parts.push(region);
  if (street) parts.push(street);
  if (house) parts.push("д. " + house);

  const label = parts.length > 0 ? parts.join(", ") : (row.display_name ?? "").trim();
  if (!label) return null;
  return { label, region, street, house };
}

export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return NextResponse.json({ suggestions: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const url =
      "https://nominatim.openstreetmap.org/search?" +
      new URLSearchParams({
        format: "json",
        addressdetails: "1",
        countrycodes: "ru",
        "accept-language": "ru",
        limit: "6",
        q,
      }).toString();

    const res = await fetch(url, {
      headers: {
        "User-Agent": "GoraSchet/1.0 (+https://goraschet.ru)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({ suggestions: [] }, { headers: { "Cache-Control": "no-store" } });
    }

    const rows = (await res.json()) as NominatimRow[];
    const seen = new Set<string>();
    const suggestions: { label: string; region: string; street: string; house: string }[] = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      const formatted = formatRussianSuggestion(r);
      if (formatted && !seen.has(formatted.label)) {
        seen.add(formatted.label);
        suggestions.push(formatted);
      }
    }
    return NextResponse.json({ suggestions }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ suggestions: [] }, { headers: { "Cache-Control": "no-store" } });
  }
}
