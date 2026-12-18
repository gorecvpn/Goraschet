import QRCode from "qrcode";

export async function QrCodeSvg({ value, size = 148 }: { value: string; size?: number }) {
  const svg = await QRCode.toString(value, {
    type: "svg",
    margin: 1,
    width: size,
    color: { dark: "#0d2118", light: "#ffffff" },
  });
  return (
    <div
      className="inline-block overflow-hidden rounded-2xl border border-[#0f2d1e]/10 bg-white p-2 shadow-sm"
      style={{ width: size + 16, height: size + 16 }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
