"use client";
export function PrintButton({ label = "Печать" }: { label?: string }) {
  return <button type="button" className="btn" onClick={() => window.print()}>{label}</button>;
}
