import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import assert from 'node:assert/strict';
import test from 'node:test';
const require = createRequire(import.meta.url);
function load(file, deps, env = {}, fetcher) {
  const code = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const m = { exports: {} };
  new Function('require', 'module', 'exports', 'process', 'fetch', code)(id => deps[id] ?? require(id), m, m.exports, { env }, fetcher);
  return m.exports;
}

for (const [guarantees, expected] of [[0, 450], [9, 450], [10, 450]]) {
  test(`lote calculado por pagamentos confirmados: ${guarantees} garantias, R$ ${expected}`, async () => {
    const paid = Array.from({ length: guarantees }, (_, index) => ({ id: index + 1, protocol: `PAID-${index}`, payment_status: 'paid', notes: 'Inscrição sem camiseta. Presskit: Não.' }));
    const target = { id: 999, protocol: 'TEST-123456', payment_status: 'pending', notes: 'Inscrição sem camiseta. Presskit: Não.' };
    const db = { from(table) {
      if (table === 'camp_registrations') return { select(fields) { if (fields.includes('id, notes')) return { eq: () => ({ maybeSingle: async () => ({ data: target, error: null }) }) }; if (fields.includes('id, payment_status')) return { eq: () => ({ maybeSingle: async () => ({ data: { id: target.id, payment_status: target.payment_status }, error: null }) }) }; return { data: [...paid, target], error: null }; } };
      if (table === 'carnet_plans') return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
      if (table === 'admin_audit_logs') { const chain = { eq: () => chain, in: async () => ({ data: [], error: null }) }; return { select: () => chain }; }
      throw new Error(`unexpected table ${table}`);
    } };
    const pricing = load('lib/registration-price.ts', { '@/lib/supabase/admin': { createSupabaseAdminClient: () => db } });
    let sent;
    const route = load('app/api/mercadopago/checkout/route.ts', { '@/lib/registration-price': pricing, '@/lib/supabase/admin': { createSupabaseAdminClient: () => db, isSupabaseAdminConfigured: () => true } }, { MERCADOPAGO_ACCESS_TOKEN: 'test-only' }, async (url, options) => { sent = JSON.parse(options.body); return Response.json({ init_point: 'https://example.test/checkout' }); });
    const response = await route.POST(new Request('https://example.test/api/mercadopago/checkout', { method: 'POST', body: JSON.stringify({ kind: 'registration', protocol: target.protocol, pagamento: 'PIX' }) }));
    assert.equal(response.status, 200);
    assert.equal(await pricing.getRegistrationPrice(target.protocol), expected);
    assert.equal(sent.items[0].unit_price, expected);
  });
}

test('sinal elegível preserva R$ 400 mesmo com o lote encerrado', async () => {
  const target = { id: 999, protocol: 'GUARANTEED-123', payment_status: 'partial', notes: 'Inscrição sem camiseta. Presskit: Não.' };
  const db = { from(table) {
    if (table === 'camp_registrations') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: target, error: null }) }), data: [target], error: null }) };
    if (table === 'carnet_plans') return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
    if (table === 'admin_audit_logs') { const chain = { eq: () => chain, in: async () => ({ data: [{ entity_id: target.id, details: { amountCents: 10_000 } }], error: null }) }; return { select: () => chain }; }
    throw new Error(`unexpected table ${table}`);
  } };
  const pricing = load('lib/registration-price.ts', { '@/lib/supabase/admin': { createSupabaseAdminClient: () => db } });
  assert.equal(await pricing.getRegistrationPrice(target.protocol), 400);
});

test('inscrição com camiseta e presskit mantêm preços fixos', async () => {
  const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 1, protocol: 'FIXED', notes: 'Inscrição com camiseta — R$ 500,00. Presskit: Sim.' }, error: null }) }) }) }) };
  const pricing = load('lib/registration-price.ts', { '@/lib/supabase/admin': { createSupabaseAdminClient: () => db } });
  assert.equal(await pricing.getRegistrationPrice('FIXED'), 550);
});
