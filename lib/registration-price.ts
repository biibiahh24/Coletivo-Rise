import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Sinais de R$ 100,00 ou mais garantem uma das vagas promocionais. */
export const PROMOTIONAL_PAYMENT_MIN_CENTS = 10_000;
export const PROMOTIONAL_SLOTS = 10;

function isFixedPriceRegistration(notes: string | null) {
  return Boolean(notes?.includes("Presskit: Sim") || notes?.includes("Presskit: em breve") || notes?.startsWith("Inscrição com camiseta"));
}

/** Conta inscrições comuns com pagamento confirmado elegível, sem contar camiseta/presskit. */
export async function getPromotionalGuaranteeIds() {
  const db = createSupabaseAdminClient();
  const registrations = await db.from("camp_registrations").select("id, protocol, payment_status, notes");
  if (registrations.error) throw registrations.error;
  const standard = (registrations.data ?? []).filter((item) => !isFixedPriceRegistration(item.notes));
  const guaranteed = new Set<number>();
  for (const item of standard) if (item.payment_status === "paid") guaranteed.add(item.id);
  const protocols = standard.map((item) => item.protocol);
  const ids = standard.map((item) => item.id);
  if (protocols.length) {
    const carnets = await db.from("carnet_plans").select("registration_protocol, paid_amount_cents").in("registration_protocol", protocols);
    if (carnets.error) throw carnets.error;
    const standardByProtocol = new Map(standard.map((item) => [item.protocol, item.id]));
    for (const carnet of carnets.data ?? []) if (carnet.paid_amount_cents >= PROMOTIONAL_PAYMENT_MIN_CENTS) {
      const id = standardByProtocol.get(carnet.registration_protocol);
      if (id) guaranteed.add(id);
    }
  }
  if (ids.length) {
    const payments = await db.from("admin_audit_logs").select("entity_id, details").eq("entity_type", "registration_payment").in("entity_id", ids);
    if (payments.error) throw payments.error;
    for (const payment of payments.data ?? []) {
      const details = payment.details as { amountCents?: unknown } | null;
      if (typeof details?.amountCents === "number" && details.amountCents >= PROMOTIONAL_PAYMENT_MIN_CENTS) guaranteed.add(payment.entity_id);
    }
  }
  return guaranteed;
}

export async function countPromotionalGuarantees() {
  return (await getPromotionalGuaranteeIds()).size;
}

export async function getRegistrationPrice(protocol: string) {
  const db = createSupabaseAdminClient();
  const { data: registration, error } = await db.from("camp_registrations")
    .select("id, notes").eq("protocol", protocol).maybeSingle();
  if (error || !registration) throw new Error("registration_unavailable");
  if (registration.notes?.includes("Presskit: Sim") || registration.notes?.includes("Presskit: em breve")) return 550;
  if (registration.notes?.startsWith("Inscrição com camiseta")) return 500;
  const guarantees = await getPromotionalGuaranteeIds();
  if (guarantees.has(registration.id)) return 400;
  // Após as 10 garantias, inscrições sem pagamento elegível (inclusive as antigas)
  // deixam de herdar o lote promocional e passam ao valor normal.
  return guarantees.size < PROMOTIONAL_SLOTS ? 400 : 450;
}

/**
 * Calcula os valores atuais de várias inscrições em lote para telas administrativas.
 * A fonte continua sendo o banco: o lote promocional e os pagamentos elegíveis
 * são avaliados no servidor, sem aceitar preço vindo do cliente.
 */
export async function getRegistrationPrices(protocols: string[]) {
  const uniqueProtocols = [...new Set(protocols)].filter(Boolean);
  if (!uniqueProtocols.length) return new Map<string, number>();

  const db = createSupabaseAdminClient();
  const registrations = await db.from("camp_registrations").select("id, protocol, payment_status, notes");
  if (registrations.error) throw registrations.error;

  const allRows = registrations.data ?? [];
  const requested = new Set(uniqueProtocols);
  const rows = allRows.filter((item) => requested.has(item.protocol));
  const standard = allRows.filter((item) => !isFixedPriceRegistration(item.notes));
  const guaranteed = new Set<number>();
  for (const item of standard) if (item.payment_status === "paid") guaranteed.add(item.id);

  const standardByProtocol = new Map(standard.map((item) => [item.protocol, item.id]));
  const standardProtocols = standard.map((item) => item.protocol);
  const standardIds = standard.map((item) => item.id);
  if (standardProtocols.length) {
    const carnets = await db.from("carnet_plans").select("registration_protocol, paid_amount_cents").in("registration_protocol", standardProtocols);
    if (carnets.error) throw carnets.error;
    for (const carnet of carnets.data ?? []) {
      const id = standardByProtocol.get(carnet.registration_protocol);
      if (id && carnet.paid_amount_cents >= PROMOTIONAL_PAYMENT_MIN_CENTS) guaranteed.add(id);
    }
  }
  if (standardIds.length) {
    const payments = await db.from("admin_audit_logs").select("entity_id, details").eq("entity_type", "registration_payment").in("entity_id", standardIds);
    if (payments.error) throw payments.error;
    for (const payment of payments.data ?? []) {
      const details = payment.details as { amountCents?: unknown } | null;
      if (typeof details?.amountCents === "number" && details.amountCents >= PROMOTIONAL_PAYMENT_MIN_CENTS) guaranteed.add(payment.entity_id);
    }
  }

  const prices = new Map<string, number>();
  for (const item of rows) {
    const price = item.notes?.includes("Presskit: Sim") || item.notes?.includes("Presskit: em breve")
      ? 550
      : item.notes?.startsWith("Inscrição com camiseta")
        ? 500
        : guaranteed.has(item.id)
          ? 400
          : guaranteed.size < PROMOTIONAL_SLOTS ? 400 : 450;
    prices.set(item.protocol, price);
  }
  return prices;
}
