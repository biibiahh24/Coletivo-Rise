import { z } from "zod";
import { getAdminAuthConfigurationError, getAdminForRequest, sameOrigin } from "@/lib/admin-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const adminText = (max: number) => z.preprocess((value) => value == null ? "" : value, z.string().trim().max(max));
const adminRequiredText = (max: number) => z.preprocess((value) => value == null ? "" : value, z.string().trim().min(1).max(max));
const adminPhone = z.preprocess((value) => String(value ?? "").replace(/\D/g, ""), z.string().regex(/^\d{10,11}$/, "Informe um telefone com DDD."));

const updateSchema = z.union([
  z.object({
    kind: z.literal("registration"),
    id: z.number().int().positive(),
    status: z.enum(["pending", "confirmed", "waitlist", "cancelled"]),
    paymentStatus: z.enum(["pending", "partial", "paid", "refunded"]),
    fullName: adminRequiredText(120),
    age: z.coerce.number().int().min(10).max(99),
    guardianName: adminText(120),
    phone: adminPhone,
    church: adminRequiredText(120),
    location: adminRequiredText(160),
    allergies: adminText(300),
    medication: adminText(300),
    dietaryRestrictions: adminText(300),
    attendedBefore: z.enum(["Sim", "Não"]),
    shirtSize: z.enum(["Sem camiseta", "PP", "P", "M", "G", "GG", "XG"]),
    paymentMethod: z.enum(["PIX", "Cartão", "Dinheiro", "Carnê"]),
    notes: adminText(1000),
  }).superRefine((data, context) => {
    if (data.age < 18 && !data.guardianName) context.addIssue({ code: z.ZodIssueCode.custom, path: ["guardianName"], message: "Informe o responsável para menores de 18 anos." });
  }),
  z.object({
    kind: z.literal("shirt"),
    id: z.number().int().positive(),
    status: z.enum(["pending", "separated", "delivered", "cancelled"]),
    paymentStatus: z.enum(["pending", "partial", "paid", "refunded"]),
    fullName: adminRequiredText(120),
    phone: adminPhone,
    edition: z.enum(["Camiseta Rise — Levanta-te Off-white", "Camiseta Rise — Levanta-te Roxa", "Camiseta Rise — Geração que se levanta", "Presskit Rise"]),
    size: z.enum(["P", "M", "G", "GG"]),
    quantity: z.coerce.number().int().min(1).max(20),
    paymentMethod: z.enum(["PIX", "Cartão", "Dinheiro"]),
  }),
]);

const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function PATCH(request: Request) {
  if (getAdminAuthConfigurationError()) return reply({ error: "Autenticação administrativa não configurada." }, 503);
  const admin = await getAdminForRequest(request.headers);
  if (!admin) return reply({ error: "Acesso não autorizado." }, 403);
  if (!sameOrigin(request)) return reply({ error: "Origem não autorizada." }, 403);
  if (!request.headers.get("content-type")?.includes("application/json")) return reply({ error: "Formato inválido." }, 415);

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return reply({ error: "Dados inválidos." }, 400);
  }
  const parsed = updateSchema.safeParse(raw);
  if (!parsed.success) return reply({ error: "Atualização inválida." }, 400);

  const now = Math.floor(Date.now() / 1000);
  const data = parsed.data;
  const db = createSupabaseAdminClient();
  const table = data.kind === "registration" ? "camp_registrations" : "shirt_orders";
  const statusField = data.kind === "registration" ? "registration_status" : "order_status";
  const editableFields = data.kind === "registration"
    ? {
        full_name: data.fullName, age: data.age, guardian_name: data.guardianName || null,
        phone: data.phone, phone_normalized: data.phone, church: data.church, location: data.location,
        allergies: data.allergies || null, medication: data.medication || null,
        dietary_restrictions: data.dietaryRestrictions || null, attended_before: data.attendedBefore,
        shirt_size: data.shirtSize, payment_method: data.paymentMethod, notes: data.notes || null,
      }
    : {
        full_name: data.fullName, phone: data.phone, edition: data.edition,
        size: data.size, quantity: data.quantity, payment_method: data.paymentMethod,
      };
  const { data: updated, error } = await db.from(table)
    .update({ ...editableFields, [statusField]: data.status, payment_status: data.paymentStatus, updated_at: now })
    .eq("id", data.id)
    .select("id")
    .maybeSingle();
  if (error) return reply({ error: "Não foi possível atualizar o registro." }, 500);
  if (!updated) return reply({ error: "Registro não encontrado." }, 404);
  await db.from("admin_audit_logs").insert({ actor_email: admin.email, action: "record_update", entity_type: data.kind, entity_id: data.id, details: { fields: [...Object.keys(editableFields), statusField, "payment_status"] }, created_at: now });
  return reply({ ok: true });
}

export async function DELETE(request: Request) {
  if (getAdminAuthConfigurationError()) return reply({ error: "Autenticação administrativa não configurada." }, 503);
  const admin = await getAdminForRequest(request.headers);
  if (!admin) return reply({ error: "Acesso não autorizado." }, 403);
  if (!sameOrigin(request)) return reply({ error: "Origem não autorizada." }, 403);
  let raw: unknown;
  try { raw = await request.json(); } catch { return reply({ error: "Dados inválidos." }, 400); }
  const parsed = z.object({ kind: z.enum(["registration", "shirt"]), id: z.number().int().positive() }).safeParse(raw);
  if (!parsed.success) return reply({ error: "Registro inválido." }, 400);
  const db = createSupabaseAdminClient();
  const table = parsed.data.kind === "registration" ? "camp_registrations" : "shirt_orders";
  const lookup = await db.from(table).select("id, receipt_key").eq("id", parsed.data.id).maybeSingle();
  if (lookup.error) return reply({ error: "Não foi possível localizar o registro." }, 500);
  if (!lookup.data) return reply({ error: "Registro não encontrado." }, 404);
  const { error } = await db.from(table).delete().eq("id", parsed.data.id);
  if (error) return reply({ error: "Não foi possível apagar o registro." }, 500);
  if (parsed.data.kind === "registration" && lookup.data.receipt_key) await db.storage.from("receipts").remove([lookup.data.receipt_key]);
  await db.from("admin_audit_logs").insert({ actor_email: admin.email, action: "record_delete", entity_type: parsed.data.kind, entity_id: parsed.data.id, details: {}, created_at: Math.floor(Date.now() / 1000) });
  return reply({ ok: true });
}

