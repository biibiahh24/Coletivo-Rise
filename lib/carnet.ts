import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getRegistrationPrice, PROMOTIONAL_PAYMENT_MIN_CENTS } from "@/lib/registration-price";

const DUE_DATE = "2027-01-25";

export function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "").slice(-13);
}

function lookupSecret() {
  // Accept both spellings so existing Vercel environments remain compatible.
  const secret = process.env.CARNE_LOOKUP_SECRET?.trim()
    ?? process.env.CARNET_LOOKUP_SECRET?.trim()
    ?? process.env.ADMIN_GATEWAY_SECRET?.trim()
    // Supabase's server key is already present in production and never reaches the client.
    ?? process.env.SUPABASE_SECRET_KEY?.trim()
    ?? process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret) throw new Error("CARNE_LOOKUP_SECRET não configurado.");
  return secret;
}

function encodeBase64Url(value: string) {
  return btoa(value).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string) {
  return atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4));
}

async function signLookupPayload(payload: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(lookupSecret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return encodeBase64Url(String.fromCharCode(...new Uint8Array(signature)));
}

async function verifyLookupToken(token: string) {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) throw new Error("invalid_token");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(lookupSecret()), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("HMAC", key, Uint8Array.from(atob(signature.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - signature.length % 4) % 4)), (char) => char.charCodeAt(0)), new TextEncoder().encode(payload));
  const parsed = JSON.parse(decodeBase64Url(payload)) as { id?: string; phone?: string; exp?: number };
  if (!valid || !parsed.id || !parsed.phone || !parsed.exp || parsed.exp < Date.now()) throw new Error("invalid_token");
  return parsed;
}

export async function createCarnetLookupToken(planId: string, phone: string) {
  const payload = encodeBase64Url(JSON.stringify({ id: planId, phone: normalizePhone(phone), exp: Date.now() + 30 * 60 * 1000 }));
  return `${payload}.${await signLookupPayload(payload)}`;
}

export async function createRegistrationLookupToken(registrationId: number, phone: string) {
  const payload = encodeBase64Url(JSON.stringify({ id: String(registrationId), phone: normalizePhone(phone), exp: Date.now() + 30 * 60 * 1000 }));
  return `${payload}.${await signLookupPayload(payload)}`;
}

export async function getRegistrationByToken(token: string) {
  try {
    const parsed = await verifyLookupToken(token);
    const db = createSupabaseAdminClient();
    const registration = await db.from("camp_registrations").select("id, protocol, full_name, phone, registration_status, payment_status, payment_method, shirt_size, notes, created_at").eq("id", Number(parsed.id)).eq("phone_normalized", parsed.phone).maybeSingle();
    if (registration.error || !registration.data) return registration;
    const totalAmountCents = (await getRegistrationPrice(registration.data.protocol)) * 100;
    const audit = await db.from("admin_audit_logs").select("details").eq("entity_type", "registration_payment").eq("entity_id", registration.data.id);
    const adminPaidAmountCents = (audit.data ?? []).reduce((sum, item) => {
      const details = item.details as { amountCents?: unknown } | null;
      return sum + (typeof details?.amountCents === "number" ? Math.max(0, details.amountCents) : 0);
    }, 0);
    if (registration.data.payment_method !== "Carnê") {
      const paidAmountCents = registration.data.payment_status === "paid" ? totalAmountCents : Math.min(totalAmountCents, adminPaidAmountCents);
      return { data: { ...registration.data, paymentSummary: { totalAmountCents, paidAmountCents, remainingAmountCents: Math.max(0, totalAmountCents - paidAmountCents), paymentMethod: registration.data.payment_method } }, error: null };
    }
    const carnet = await db.from("carnet_plans").select("id, total_amount_cents, paid_amount_cents, due_date, status").eq("registration_protocol", registration.data.protocol).maybeSingle();
    if (carnet.error || !carnet.data) return { data: registration.data, error: null };
    const currentCarnet = await refreshCarnetPrice(carnet.data, registration.data.protocol);
    const carnetPaidAmountCents = currentCarnet.paid_amount_cents + adminPaidAmountCents;
    const paidAmountCents = Math.min(currentCarnet.total_amount_cents, carnetPaidAmountCents);
    const remainingAmountCents = Math.max(0, currentCarnet.total_amount_cents - paidAmountCents);
    const carnetToken = await createCarnetLookupToken(currentCarnet.id, registration.data.phone);
    return { data: { ...registration.data, paymentSummary: { totalAmountCents: currentCarnet.total_amount_cents, paidAmountCents, remainingAmountCents, paymentMethod: registration.data.payment_method }, carnet: { totalAmountCents: currentCarnet.total_amount_cents, paidAmountCents, remainingAmountCents, dueDate: currentCarnet.due_date, status: currentCarnet.status, url: `/carnes?token=${encodeURIComponent(carnetToken)}` } }, error: null };
  } catch {
    return { data: null, error: null };
  }
}

async function refreshCarnetPrice<T extends { id: string; registration_protocol?: string; total_amount_cents: number; paid_amount_cents: number; due_date: string; status: string }>(plan: T, protocol: string) {
  if (plan.paid_amount_cents >= PROMOTIONAL_PAYMENT_MIN_CENTS) return plan;
  const currentTotal = (await getRegistrationPrice(protocol)) * 100;
  if (currentTotal === plan.total_amount_cents) return plan;
  const db = createSupabaseAdminClient();
  const updated = await db.from("carnet_plans").update({ total_amount_cents: currentTotal, updated_at: Math.floor(Date.now() / 1000) }).eq("id", plan.id).select("id, registration_protocol, full_name, phone, total_amount_cents, paid_amount_cents, due_date, status").maybeSingle();
  return updated.data ?? { ...plan, total_amount_cents: currentTotal };
}

export function hashCarnetToken(token: string) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)).then((digest) =>
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

function createAccessToken() {
  return `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
}

export async function createCarnetPlan(input: { protocol: string; fullName: string; phone: string }) {
  const db = createSupabaseAdminClient();
  const totalAmountCents = (await getRegistrationPrice(input.protocol)) * 100;
  const accessToken = createAccessToken();
  const accessTokenHash = await hashCarnetToken(accessToken);
  const now = Math.floor(Date.now() / 1000);
  const { data, error } = await db.from("carnet_plans").insert({
    registration_protocol: input.protocol,
    full_name: input.fullName,
    phone: input.phone,
    phone_normalized: normalizePhone(input.phone),
    access_token_hash: accessTokenHash,
    total_amount_cents: totalAmountCents,
    due_date: DUE_DATE,
    created_at: now,
    updated_at: now,
  }).select("id, total_amount_cents, paid_amount_cents, due_date, status").single();
  if (error || !data) throw error ?? new Error("carnet_creation_failed");
  return { ...data, accessToken };
}

export async function getCarnetByToken(token: string) {
  const hash = await hashCarnetToken(token);
  const db = createSupabaseAdminClient();
  const direct = await db.from("carnet_plans").select("id, registration_protocol, full_name, phone, total_amount_cents, paid_amount_cents, due_date, status").eq("access_token_hash", hash).maybeSingle();
  if (direct.error) return direct;
  if (direct.data) return { ...direct, data: await refreshCarnetPrice(direct.data, direct.data.registration_protocol) };
  try {
    const parsed = await verifyLookupToken(token);
    const lookup = await db.from("carnet_plans").select("id, registration_protocol, full_name, phone, total_amount_cents, paid_amount_cents, due_date, status").eq("id", parsed.id).eq("phone_normalized", parsed.phone).maybeSingle();
    if (lookup.error || !lookup.data) return lookup;
    return { ...lookup, data: await refreshCarnetPrice(lookup.data, lookup.data.registration_protocol) };
  } catch {
    return { data: null, error: null };
  }
}
