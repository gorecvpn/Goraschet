import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ГораСчёт",
    short_name: "ГораСчёт",
    description: "Договоры, график платежей, кассы и должники — с телефона и компьютера",
    id: "/",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#16B364",
    theme_color: "#16A34A",
    lang: "ru",
    categories: ["finance", "business"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      {
        name: "Клиенты",
        short_name: "Клиенты",
        description: "Список клиентов",
        url: "/clients",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Оплаты",
        short_name: "Оплаты",
        description: "Журнал оплат и приём платежей",
        url: "/payments",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Договоры",
        short_name: "Договоры",
        description: "Договоры рассрочки",
        url: "/contracts",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Калькулятор",
        short_name: "Калькулятор",
        description: "Калькулятор рассрочки мурабаха",
        url: "/calculator",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
