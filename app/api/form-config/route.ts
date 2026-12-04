import { isSupabaseAdminConfigured } from "@/lib/supabase/admin";
import { countPromotionalGuarantees, PROMOTIONAL_LOT_CLOSED, PROMOTIONAL_SLOTS } from "@/lib/registration-price";

export const dynamic = "force-dynamic";

export async function GET() {
  const siteKey = process.env.TURNSTILE_SITE_KEY ?? "";
  // Em caso de indisponibilidade do contador, não anuncie novamente um lote já encerrado.
  // Quando o banco estiver disponível, o valor abaixo é substituído pela contagem real.
  let promotionalGuarantees = PROMOTIONAL_SLOTS;
  if (isSupabaseAdminConfigured()) {
    try {
      promotionalGuarantees = await countPromotionalGuarantees();
    } catch {
      // Keep the public form available if the optional lot counter is unavailable.
    }
  }
  const currentLote = !PROMOTIONAL_LOT_CLOSED && promotionalGuarantees < PROMOTIONAL_SLOTS
    ? "10 primeiras vagas com sinal — R$ 400,00"
    : "Demais inscrições — R$ 450,00";
  return Response.json(
    { configured: Boolean(siteKey), siteKey, currentLote },
    { headers: { "Cache-Control": "no-store" } },
  );
}
