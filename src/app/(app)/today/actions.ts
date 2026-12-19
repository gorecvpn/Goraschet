"use server";
import { act } from "@/lib/action";
import { addPayment } from "@/lib/payments";
import { todayDate } from "@/lib/dates";
import { str } from "@/lib/form";

export async function quickAcceptTodayPayment(fd: FormData) {
  return act(
    "/today",
    async (u) => {
      const contractId = str(fd, "contractId");
      const cashboxId = str(fd, "cashboxId");
      const amount = parseInt(str(fd, "amount"), 10);
      if (!Number.isInteger(amount) || amount <= 0) throw new Error("Неверная сумма");
      await addPayment(u, {
        contractId,
        cashboxId,
        amount,
        date: todayDate(),
        note: "Принято из раздела «Входящие»",
      });
    },
    { roles: ["OWNER", "MANAGER", "CASHIER"], ok: "Оплата принята" },
  );
}
