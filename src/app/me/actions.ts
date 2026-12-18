"use server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import {
  allocateUniquePublicId,
  createPersonSession,
  destroyPersonSession,
  hashPin,
  requirePerson,
  verifyPersonPinWithLockout,
} from "@/lib/personAuth";
import {
  canBuyerCancel,
  canBuyerConfirmReceipt,
  canBuyerSelectOffer,
  canBuyerSignRemote,
  canSellerConfirmHandover,
  canSellerRespond,
  generateDealCode,
  isValidPin,
  isValidRuPhone,
  normalizeRuPhone,
  parsePublicId,
} from "@/lib/p2p";
import { finalizeP2pDealToContract } from "@/lib/p2pFinalize";
import { frozenDealErrorMessage } from "@/lib/disputes";
import { parseRub } from "@/lib/money";
import { opt, str } from "@/lib/form";
import type { P2pFulfillmentMode } from "@prisma/client";
import { assertNotBlacklisted } from "@/lib/antifraud";
import { getFeatureFlags } from "@/lib/featureFlags";

function fail(url: string, msg: string): never {
  const sep = url.includes("?") ? "&" : "?";
  redirect(url + sep + "err=" + encodeURIComponent(msg));
}

function ok(url: string, msg: string): never {
  const sep = url.includes("?") ? "&" : "?";
  redirect(url + sep + "ok=" + encodeURIComponent(msg));
}

export async function personLoginAction(fd: FormData) {
  const phone = normalizeRuPhone(opt(fd, "phone"));
  const pin = (opt(fd, "pin") ?? "").trim();
  if (!isValidRuPhone(phone)) fail("/me/login", "Введите корректный российский номер телефона");
  if (!isValidPin(pin)) fail("/me/login", "PIN-код должен состоять из 6 цифр");

  const person = await prisma.personAccount.findUnique({ where: { phone } });
  if (!person) fail("/me/login", "Аккаунт с этим номером не найден. Зарегистрируйтесь.");
  try {
    await assertNotBlacklisted({ phone: person.phone, passport: person.passport }, "Вход недоступен");
  } catch (e) {
    fail("/me/login", e instanceof Error ? e.message : "Вход недоступен");
  }

  const check = await verifyPersonPinWithLockout(person, pin);
  if (!check.ok) fail("/me/login", check.error);

  await createPersonSession(person.id);
  redirect("/me");
}

export async function personRegisterAction(fd: FormData) {
  const verificationId = opt(fd, "verificationId");
  const fullName = opt(fd, "fullName");
  const city = opt(fd, "city");
  const pin = (opt(fd, "pin") ?? "").trim();
  const pinConfirm = (opt(fd, "pinConfirm") ?? "").trim();

  if (!verificationId) fail("/me/register", "Сначала подтвердите номер телефона звонком");
  if (!fullName || !city) fail("/me/register", "Укажите ФИО и город");
  if (!isValidPin(pin)) fail("/me/register", "PIN-код должен состоять ровно из 6 цифр");
  if (pin !== pinConfirm) fail("/me/register", "PIN-коды не совпадают");

  const v = await prisma.phoneVerification.findUnique({ where: { id: verificationId } });
  if (!v || v.purpose !== "REGISTER" || v.status !== "VERIFIED") {
    fail("/me/register", "Подтверждение номера не найдено или уже использовано");
  }

  try {
    await assertNotBlacklisted({ phone: v.phone }, "Регистрация недоступна");
  } catch (e) {
    fail("/me/register", e instanceof Error ? e.message : "Регистрация недоступна");
  }

  const existing = await prisma.personAccount.findUnique({ where: { phone: v.phone } });
  if (existing) fail("/me/login", "Этот номер уже зарегистрирован. Войдите по PIN-коду.");

  const pinHash = await hashPin(pin);
  const person = await prisma.$transaction(async (tx) => {
    const consumed = await tx.phoneVerification.updateMany({
      where: { id: v.id, status: "VERIFIED" },
      data: { status: "CONSUMED" },
    });
    if (consumed.count !== 1) throw new Error("Подтверждение уже использовано");
    const publicId = await allocateUniquePublicId(tx);
    return tx.personAccount.create({
      data: {
        phone: v.phone,
        publicId,
        pinHash,
        fullName,
        city,
      },
    });
  });

  await createPersonSession(person.id);
  ok("/me", "Добро пожаловать! Ваш уникальный 7-значный ID создан.");
}

export async function personResetPinAction(fd: FormData) {
  const verificationId = opt(fd, "verificationId");
  const pin = (opt(fd, "pin") ?? "").trim();
  const pinConfirm = (opt(fd, "pinConfirm") ?? "").trim();

  if (!verificationId) fail("/me/reset-pin", "Сначала подтвердите номер телефона звонком");
  if (!isValidPin(pin)) fail("/me/reset-pin", "PIN-код должен состоять ровно из 6 цифр");
  if (pin !== pinConfirm) fail("/me/reset-pin", "PIN-коды не совпадают");

  const v = await prisma.phoneVerification.findUnique({ where: { id: verificationId } });
  if (!v || v.purpose !== "RESET_PIN" || v.status !== "VERIFIED") {
    fail("/me/reset-pin", "Подтверждение номера не найдено или уже использовано");
  }

  const person = await prisma.personAccount.findUnique({ where: { phone: v.phone } });
  if (!person) fail("/me/register", "Аккаунт не найден");
  try {
    await assertNotBlacklisted({ phone: person.phone, passport: person.passport }, "Восстановление PIN недоступно");
  } catch (e) {
    fail("/me/login", e instanceof Error ? e.message : "Восстановление PIN недоступно");
  }
  if (person.blockedAt) fail("/me/login", "Аккаунт заблокирован администратором");

  const pinHash = await hashPin(pin);
  await prisma.$transaction(async (tx) => {
    const consumed = await tx.phoneVerification.updateMany({
      where: { id: v.id, status: "VERIFIED" },
      data: { status: "CONSUMED" },
    });
    if (consumed.count !== 1) throw new Error("Подтверждение уже использовано");
    await tx.personAccount.update({
      where: { id: person.id },
      data: { pinHash, pinFailedAttempts: 0, pinLockedUntil: null, mustResetPin: false },
    });
  });

  await createPersonSession(person.id);
  ok("/me", "Новый PIN-код сохранён");
}

export async function personLogoutAction() {
  await destroyPersonSession();
  redirect("/me/login");
}

export async function updatePersonProfileAction(fd: FormData) {
  const me = await requirePerson();
  const fullName = opt(fd, "fullName");
  const city = opt(fd, "city");
  const passport = opt(fd, "passport");
  const address = opt(fd, "address");
  const workplace = opt(fd, "workplace");
  const incRaw = opt(fd, "monthlyIncome");
  let monthlyIncome: number | null = null;
  if (incRaw) {
    try {
      monthlyIncome = parseRub(incRaw);
    } catch {
      fail("/me?tab=profile", "Неверно указан доход");
    }
  }
  try {
    await assertNotBlacklisted({ phone: me.phone, passport: passport ?? me.passport }, "Сохранение профиля недоступно");
  } catch (e) {
    fail("/me?tab=profile", e instanceof Error ? e.message : "Сохранение профиля недоступно");
  }
  await prisma.personAccount.update({
    where: { id: me.id },
    data: { fullName, city, passport, address, workplace, monthlyIncome },
  });
  ok("/me?tab=profile", "Профиль обновлён");
}

export async function createP2pDealAction(fd: FormData) {
  const me = await requirePerson();
  const flags = await getFeatureFlags();
  if (!flags.exchangeEnabled) {
    fail("/me/buy", "Биржа Мурабаха временно отключена администратором");
  }
  const sellerPublicId = parsePublicId(opt(fd, "sellerPublicId"));
  if (!sellerPublicId) fail("/me/buy", "Введите корректный 7-значный ID продавца");

  const seller = await prisma.personAccount.findUnique({ where: { publicId: sellerPublicId } });
  if (!seller) fail("/me/buy", "Продавец с таким 7-значным ID не найден");
  if (seller.id === me.id) fail("/me/buy", "Нельзя оформить покупку у самого себя");
  if (seller.blockedAt) fail("/me/buy", "Аккаунт продавца заблокирован");
  try {
    await assertNotBlacklisted({ phone: me.phone, passport: me.passport }, "Оформление сделки Мурабаха недоступно");
  } catch (e) {
    fail("/me/buy", e instanceof Error ? e.message : "Оформление сделки Мурабаха недоступно");
  }
  try {
    await assertNotBlacklisted({ phone: seller.phone, passport: seller.passport }, "Оформление сделки Мурабаха с этим продавцом недоступно");
  } catch (e) {
    fail("/me/buy", e instanceof Error ? e.message : "Оформление сделки Мурабаха недоступно");
  }

  let itemName: string;
  let city: string;
  let buyerFullName: string;
  let itemPrice: number;
  try {
    itemName = str(fd, "itemName");
    city = str(fd, "city");
    buyerFullName = str(fd, "buyerFullName");
    itemPrice = parseRub(str(fd, "itemPrice"));
  } catch (e) {
    fail("/me/buy", e instanceof Error ? e.message : "Заполните все обязательные поля");
  }
  if (itemPrice <= 0) fail("/me/buy", "Цена товара должна быть больше нуля");

  const buyerPassportEarly = opt(fd, "buyerPassport");
  if (buyerPassportEarly) {
    try {
      await assertNotBlacklisted({ passport: buyerPassportEarly }, "Оформление сделки Мурабаха недоступно");
    } catch (e) {
      fail("/me/buy", e instanceof Error ? e.message : "Оформление сделки Мурабаха недоступно");
    }
  }

  const desiredTermMonths = Math.max(1, Math.min(60, parseInt(opt(fd, "desiredTermMonths") ?? "6", 10) || 6));

  const buyerPassport = opt(fd, "buyerPassport");
  const buyerAddress = opt(fd, "buyerAddress");
  const buyerWorkplace = opt(fd, "buyerWorkplace");
  const incRaw = opt(fd, "buyerMonthlyIncome");
  let buyerMonthlyIncome: number | null = null;
  if (incRaw) {
    try {
      buyerMonthlyIncome = parseRub(incRaw);
    } catch {
      fail("/me/buy", "Неверно указан ежемесячный доход");
    }
  }

  let code = generateDealCode();
  for (let i = 0; i < 10; i++) {
    const exists = await prisma.p2pDeal.findUnique({ where: { code }, select: { id: true } });
    if (!exists) break;
    code = generateDealCode();
  }

  const deal = await prisma.$transaction(async (tx) => {
    // Сохраняем свежие анкетные данные в профиле покупателя для следующих заявок
    await tx.personAccount.update({
      where: { id: me.id },
      data: {
        fullName: buyerFullName,
        city,
        ...(buyerPassport ? { passport: buyerPassport } : {}),
        ...(buyerAddress ? { address: buyerAddress } : {}),
        ...(buyerWorkplace ? { workplace: buyerWorkplace } : {}),
        ...(buyerMonthlyIncome != null ? { monthlyIncome: buyerMonthlyIncome } : {}),
      },
    });
    return tx.p2pDeal.create({
      data: {
        code,
        buyerId: me.id,
        sellerId: seller.id,
        status: "WAITING_SELLER",
        itemName,
        itemCategory: opt(fd, "itemCategory"),
        itemDescription: opt(fd, "itemDescription"),
        itemPrice,
        desiredTermMonths,
        desiredIntervalDays: null, // платежи всегда ежемесячные
        city,
        buyerFullName,
        buyerPhone: me.phone,
        buyerPassport,
        buyerAddress,
        buyerWorkplace,
        buyerMonthlyIncome,
        buyerGuarantor: opt(fd, "buyerGuarantor"),
        buyerComment: opt(fd, "buyerComment"),
      },
    });
  });

  ok("/me/deals/" + deal.id, "Заявка отправлена продавцу на подтверждение");
}

export async function cancelP2pDealAction(dealId: string) {
  const me = await requirePerson();
  const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
  if (!deal || deal.buyerId !== me.id) fail("/me", "Сделка не найдена");
  if (deal.frozen) fail("/me/deals/" + dealId, frozenDealErrorMessage(deal.frozenReason));
  if (!canBuyerCancel(deal.status)) {
    fail("/me/deals/" + dealId, "Нельзя отменить сделку после выбора компании");
  }
  await prisma.$transaction(async (tx) => {
    await tx.p2pDeal.updateMany({
      where: { id: dealId, buyerId: me.id, status: { in: ["WAITING_SELLER", "OPEN_FOR_OFFERS"] } },
      data: { status: "CANCELLED", cancelledBy: "BUYER", cancelReason: "Отменено покупателем" },
    });
    await tx.p2pOffer.updateMany({
      where: { dealId, status: "PENDING" },
      data: { status: "CLOSED" },
    });
  });
  ok("/me/deals/" + dealId, "Заявка отменена");
}

export async function sellerConfirmDealAction(dealId: string, fd: FormData) {
  const me = await requirePerson();
  const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
  if (!deal || deal.sellerId !== me.id) fail("/me", "Сделка не найдена");
  if (deal.frozen) fail("/me/deals/" + dealId, frozenDealErrorMessage(deal.frozenReason));
  if (!canSellerRespond(deal.status)) fail("/me/deals/" + dealId, "Сделка уже обработана");

  const photo = opt(fd, "sellerPhotoData");
  if (photo && photo.length > 600000) {
    fail("/me/deals/" + dealId, "Фото слишком большое, выберите изображение поменьше");
  }

  const updated = await prisma.p2pDeal.updateMany({
    where: { id: dealId, sellerId: me.id, status: "WAITING_SELLER" },
    data: {
      status: "OPEN_FOR_OFFERS",
      sellerConfirmedAt: new Date(),
      sellerSerialNumber: opt(fd, "sellerSerialNumber"),
      sellerItemNotes: opt(fd, "sellerItemNotes"),
      sellerPhotoData: photo,
    },
  });
  if (updated.count !== 1) fail("/me/deals/" + dealId, "Сделка уже изменила статус");
  ok("/me/deals/" + dealId, "Сделка подтверждена и опубликована на бирже компаний рассрочки!");
}

export async function sellerDeclineDealAction(dealId: string, fd: FormData) {
  const me = await requirePerson();
  const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
  if (!deal || deal.sellerId !== me.id) fail("/me", "Сделка не найдена");
  if (deal.frozen) fail("/me/deals/" + dealId, frozenDealErrorMessage(deal.frozenReason));
  if (!canSellerRespond(deal.status)) fail("/me/deals/" + dealId, "Сделка уже обработана");

  await prisma.p2pDeal.updateMany({
    where: { id: dealId, sellerId: me.id, status: "WAITING_SELLER" },
    data: {
      status: "DECLINED_BY_SELLER",
      sellerDeclineReason: opt(fd, "reason") || "Отклонено продавцом",
    },
  });
  ok("/me/deals/" + dealId, "Вы отклонили заявку");
}

export async function buyerSelectOfferAction(dealId: string, offerId: string, fd: FormData) {
  const me = await requirePerson();
  const requestedMode = opt(fd, "chosenMode") as P2pFulfillmentMode | null;

  try {
    await prisma.$transaction(async (tx) => {
      const deal = await tx.p2pDeal.findUnique({ where: { id: dealId } });
      if (!deal || deal.buyerId !== me.id) throw new Error("Сделка не найдена");
      const offer = await tx.p2pOffer.findUnique({ where: { id: offerId } });
      if (!offer || offer.dealId !== dealId) throw new Error("Предложение не найдено");
      if (!canBuyerSelectOffer(deal.status, offer.status)) {
        throw new Error("Нельзя выбрать это предложение — статус сделки изменился");
      }

      let chosen: P2pFulfillmentMode;
      if (offer.fulfillmentMode === "BOTH") {
        chosen = requestedMode === "REMOTE" ? "REMOTE" : "OFFICE";
      } else {
        chosen = offer.fulfillmentMode;
      }

      const lock = await tx.p2pDeal.updateMany({
        where: { id: dealId, buyerId: me.id, status: "OPEN_FOR_OFFERS" },
        data: {
          status: "COMPANY_SELECTED",
          selectedOfferId: offer.id,
          selectedOrgId: offer.orgId,
          chosenFulfillmentMode: chosen,
        },
      });
      if (lock.count !== 1) throw new Error("Предложение уже выбрано");

      await tx.p2pOffer.update({ where: { id: offer.id }, data: { status: "ACCEPTED" } });
      await tx.p2pOffer.updateMany({
        where: { dealId, id: { not: offer.id }, status: "PENDING" },
        data: { status: "CLOSED" },
      });
    });
  } catch (e) {
    fail("/me/deals/" + dealId, e instanceof Error ? e.message : "Ошибка выбора компании");
  }

  ok("/me/deals/" + dealId, "Компания выбрана! Остальные предложения автоматически закрыты.");
}

export async function buyerSignRemoteAction(dealId: string, fd: FormData) {
  const me = await requirePerson();
  const pin = (opt(fd, "pin") ?? "").trim();
  const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
  if (!deal || deal.buyerId !== me.id) fail("/me", "Сделка не найдена");
  if (deal.frozen) fail("/me/deals/" + dealId, frozenDealErrorMessage(deal.frozenReason));
  if (!canBuyerSignRemote(deal)) fail("/me/deals/" + dealId, "Подписание на этом этапе недоступно");

  const check = await verifyPersonPinWithLockout(me, pin);
  if (!check.ok) fail("/me/deals/" + dealId, check.error);

  await prisma.p2pDeal.updateMany({
    where: { id: dealId, buyerId: me.id, status: "COMPANY_SELECTED", buyerSignedAt: null },
    data: { buyerSignedAt: new Date() },
  });
  ok("/me/deals/" + dealId, "Договор мурабахи подписан вашим PIN-кодом. Ждём оплату выкупа компанией.");
}

export async function sellerConfirmHandoverAction(dealId: string, fd: FormData) {
  const me = await requirePerson();
  const pin = (opt(fd, "pin") ?? "").trim();
  const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
  if (!deal || deal.sellerId !== me.id) fail("/me", "Сделка не найдена");
  if (deal.frozen) fail("/me/deals/" + dealId, frozenDealErrorMessage(deal.frozenReason));
  if (!canSellerConfirmHandover(deal)) {
    fail("/me/deals/" + dealId, "Подтвердить передачу можно только после оплаты выкупа компанией");
  }

  const check = await verifyPersonPinWithLockout(me, pin);
  if (!check.ok) fail("/me/deals/" + dealId, check.error);

  await prisma.p2pDeal.updateMany({
    where: { id: dealId, sellerId: me.id, status: "COMPANY_SELECTED", companyPaidSellerAt: { not: null }, sellerHandoverAt: null },
    data: { sellerHandoverAt: new Date() },
  });
  ok("/me/deals/" + dealId, "Вы подтвердили получение денег и передачу товара!");
}

export async function buyerConfirmReceiptAction(dealId: string) {
  const me = await requirePerson();
  const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
  if (!deal || deal.buyerId !== me.id) fail("/me", "Сделка не найдена");
  if (deal.frozen) fail("/me/deals/" + dealId, frozenDealErrorMessage(deal.frozenReason));
  if (!canBuyerConfirmReceipt(deal)) {
    fail("/me/deals/" + dealId, "Подтвердить получение товара можно после оплаты выкупа компанией");
  }

  await prisma.p2pDeal.updateMany({
    where: { id: dealId, buyerId: me.id, status: "COMPANY_SELECTED", companyPaidSellerAt: { not: null } },
    data: { buyerReceivedAt: new Date() },
  });

  // Если продавец уже подтвердил передачу, сразу финализируем сделку и создаём договор с графиком!
  if (deal.buyerSignedAt && deal.companyPaidSellerAt && deal.sellerHandoverAt && deal.selectedOrgId) {
    try {
      await finalizeP2pDealToContract({
        dealId: deal.id,
        orgId: deal.selectedOrgId,
        actorUserId: null,
      });
      ok("/me/deals/" + dealId, "Товар получен! Договор рассрочки и график платежей автоматически созданы.");
    } catch (e) {
      fail("/me/deals/" + dealId, e instanceof Error ? e.message : "Ошибка создания договора");
    }
  }

  ok("/me/deals/" + dealId, "Получение товара подтверждено. Ждём подтверждения продавца / менеджера.");
}
