import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("..", import.meta.url);

test("declares the database and private file bindings", async () => {
  const manifest = JSON.parse(await readFile(new URL(".openai/hosting.json", root), "utf8"));
  assert.equal(manifest.d1, "DB");
  assert.equal(manifest.r2, "BUCKET");
});

test("keeps administrative exports and submissions on server routes", async () => {
  const submissionRoute = await readFile(new URL("app/api/submissions/route.ts", root), "utf8");
  const exportRoute = await readFile(new URL("app/api/admin/export/route.ts", root), "utf8");
  const demoExportRoute = await readFile(new URL("app/api/admin/demo-export/route.ts", root), "utf8");
  const adminPage = await readFile(new URL("app/admin/page.tsx", root), "utf8");

  assert.match(submissionRoute, /camp_registrations/);
  assert.match(submissionRoute, /TURNSTILE_SECRET_KEY/);
  assert.match(exportRoute, /getAdminForRequest/);
  assert.match(exportRoute, /createSupabaseAdminClient/);
  assert.match(exportRoute, /text\/csv/);
  assert.match(demoExportRoute, /process\.env\.NODE_ENV !== "production"/);
  assert.match(demoExportRoute, /Content-Disposition/);
  assert.match(adminPage, /getAdminForRequest/);
  assert.match(adminPage, /redirect\("\/admin\/login\?next=\/admin"\)/);
  assert.match(adminPage, /Modo de demonstração local/);
  assert.match(adminPage, /process\.env\.NODE_ENV !== "production"/);
  assert.match(adminPage, /\/api\/admin\/demo-export/);
});

test("provides a Supabase-backed administrative login", async () => {
  const loginPage = await readFile(new URL("app/admin/login/page.tsx", root), "utf8");
  const loginRoute = await readFile(new URL("app/api/admin/login/route.ts", root), "utf8");
  const proxy = await readFile(new URL("proxy.ts", root), "utf8");

  assert.match(loginPage, /LoginForm/);
  assert.match(loginRoute, /signInWithPassword/);
  assert.match(loginRoute, /admin_users/);
  assert.match(proxy, /getClaims/);
});

test("separa filtros de pagamento e status das inscrições no painel", async () => {
  const adminPage = await readFile(new URL("app/admin/page.tsx", root), "utf8");
  assert.match(adminPage, /payment_paid/);
  assert.match(adminPage, /payment_partial/);
  assert.match(adminPage, /payment_any/);
  assert.match(adminPage, /Pagamento total/);
  assert.match(adminPage, /Pagamento parcial/);
  assert.match(adminPage, /Todos com pagamento/);
  assert.match(adminPage, /matchesRegistrationFilter/);
  assert.match(adminPage, /AdminFilterSelect/);
  const adminFilterSelect = await readFile(new URL("app/admin/admin-filter-select.tsx", root), "utf8");
  assert.match(adminFilterSelect, /requestSubmit/);
  assert.match(adminFilterSelect, /defaultValue/);
  assert.match(adminPage, /Lista de espera/);
  assert.match(adminPage, /Pendentes/);
});

test("links the registration page to the protected admin area", async () => {
  const siteChrome = await readFile(new URL("app/components/site-chrome.tsx", root), "utf8");
  assert.match(siteChrome, /href="\/admin"/);
  assert.match(siteChrome, /pathname === "\/inscricao"/);
  assert.match(siteChrome, /Área administrativa/);
});

test("shows a styled temporary notice for missing registration fields", async () => {
  const registrationForm = await readFile(new URL("app/components/registration-form.tsx", root), "utf8");
  const globalStyles = await readFile(new URL("app/globals.css", root), "utf8");
  assert.match(registrationForm, /noValidate/);
  assert.match(registrationForm, /showValidationNotice/);
  assert.match(registrationForm, /Falta preencher:/);
  assert.match(registrationForm, /registration-validation-notice/);
  assert.match(registrationForm, /setActiveSection\(missing\[0\]\.section\)/);
  assert.match(globalStyles, /\.registration-validation-notice/);
  assert.match(globalStyles, /registration-notice-in/);
});

test("provides a phone-based registration status lookup", async () => {
  const siteChrome = await readFile(new URL("app/components/site-chrome.tsx", root), "utf8");
  const lookupRoute = await readFile(new URL("app/api/inscricoes/lookup/route.ts", root), "utf8");
  const statusRoute = await readFile(new URL("app/api/inscricoes/[token]/route.ts", root), "utf8");
  const portal = await readFile(new URL("app/components/registration-lookup-portal.tsx", root), "utf8");
  assert.match(siteChrome, /Minha inscrição/);
  assert.doesNotMatch(siteChrome, /Meus Carnês/);
  assert.match(lookupRoute, /camp_registrations/);
  assert.match(lookupRoute, /consumeRequestRateLimit/);
  assert.match(statusRoute, /getRegistrationByToken/);
  assert.match(portal, /Status da inscrição/);
  assert.match(portal, /Escolher valor no carnê/);
  assert.match(portal, /registration-progress-fill/);
  assert.match(portal, /Mínimo de R\$ 100,00/);
  assert.match(await readFile(new URL("lib/carnet.ts", root), "utf8"), /registration_protocol/);
});

test("presents the Rise products in the interactive storefront", async () => {
  const storePage = await readFile(new URL("app/loja/page.tsx", root), "utf8");
  const editionCarousel = await readFile(new URL("app/components/edition-carousel.tsx", root), "utf8");
  const shirtOrder = await readFile(new URL("app/components/shirt-order.tsx", root), "utf8");
  const logoIntro = await readFile(new URL("app/components/logo-intro-transition.tsx", root), "utf8");
  assert.match(storePage, /Loja oficial Rise/);
  assert.match(storePage, /store-intro-visual/);
  assert.doesNotMatch(storePage, /<ProductGallery \/>/);
  assert.match(storePage, /product-showcase-section/);
  assert.match(storePage, /<EditionCarousel \/>/);
  assert.doesNotMatch(storePage, /Edição 02|Edição 03/);
  assert.match(editionCarousel, /aria-roledescription="carrossel"/);
  assert.match(editionCarousel, /Uma única camiseta/);
  assert.match(storePage, /camiseta-rise-editorial\.jpeg/);
  assert.match(editionCarousel, /camiseta-rise-detalhe\.jpeg/);
  assert.match(editionCarousel, /camiseta-rise-dupla\.jpeg/);
  assert.match(editionCarousel, /fit: "contain"/);
  assert.doesNotMatch(editionCarousel, /camiseta-rise-03\.jpeg/);
  assert.doesNotMatch(editionCarousel, /camiseta-rise-editorial\.jpeg/);
  assert.doesNotMatch(editionCarousel, /Edição 02|Edição 03/);
  assert.match(shirtOrder, /Produtos Rise/);
  assert.match(shirtOrder, /id: "rise-off-white"[\s\S]*?available: true/);
  assert.match(shirtOrder, /id: "rise-roxa"[\s\S]*?available: true/);
  assert.match(shirtOrder, /id: "geracao"[\s\S]*?available: true/);
  assert.match(shirtOrder, /isPresskit \? "R\$ 100,00" : isPurchasable \? "R\$ 50,00" : "Em breve"/);
  assert.match(shirtOrder, /isPresskit \|\| selectedVariant\.available/);
  assert.match(shirtOrder, /unitPriceCents: isPresskit \? 10000 : 5000/);
  assert.match(editionCarousel, /R\$ 50,00/);
  assert.match(shirtOrder, /if \(!isPurchasable\) return/);
  assert.match(shirtOrder, /rise-cart-trigger/);
  assert.match(shirtOrder, /Finalizar compra/);
  assert.match(shirtOrder, /role="tablist"/);
  assert.match(shirtOrder, /presskit-rise-featured\.jpg/);
  assert.match(shirtOrder, /rise-roxa.*rise-camiseta-3d-roxa\.mov/s);
  assert.match(shirtOrder, /rise-off-white.*rise-camiseta-3d-off-white\.mp4/s);
  assert.match(shirtOrder, /geracao: "\/assets\/rise-camiseta-3d-geracao\.mov"/);
  assert.match(await readFile(new URL("app/components/registration-form.tsx", root), "utf8"), /required=\{Boolean\(idade\) && Number\(idade\) < 18\}/);
  assert.match(logoIntro, /logo-rise-transparent\.png/);
  assert.match(logoIntro, /logo-intro__lockup/);
  assert.match(logoIntro, /logo-intro__letter/);
  assert.match(logoIntro, /Pular animação/);
  assert.doesNotMatch(logoIntro, /sessionStorage/);
  const adminPage = await readFile(new URL("app/admin/page.tsx", root), "utf8");
  const adminTabs = await readFile(new URL("app/admin/admin-section-tabs.tsx", root), "utf8");
  assert.match(adminPage, /registrations_all/);
  assert.match(adminTabs, />\s*Inscrições\s*</);
  assert.match(adminPage, /registrationPayments/);
  assert.match(adminPage, /paidAmountCents/);
  assert.match(adminPage, /admin-financial-summary/);
  assert.match(adminPage, /Já pago/);
  assert.match(adminPage, /Devedor/);
  assert.match(adminPage, /getRegistrationPrices/);
  const adminActions = await readFile(new URL("app/admin/admin-actions.tsx", root), "utf8");
  const adminPaymentRoute = await readFile(new URL("app/api/admin/registration-payments/route.ts", root), "utf8");
  assert.match(adminActions, /Adicionar pagamento/);
  assert.match(adminActions, /registration-payments/);
  assert.match(adminActions, /Editar informações/);
  assert.match(adminPaymentRoute, /payment_recorded/);
  assert.match(adminPaymentRoute, /paymentStatus = paidAfter >= totalCents \? "paid" : "partial"/);
  assert.match(await readFile(new URL("app/api/admin/records/route.ts", root), "utf8"), /record_update/);
  assert.match(await readFile(new URL("app/api/admin/records/route.ts", root), "utf8"), /guardianName/);
});

test("shows unique memories from previous camp editions", async () => {
  const campPage = await readFile(new URL("app/acampamento/page.tsx", root), "utf8");
  const campGallery = await readFile(new URL("app/components/camp-memory-gallery.tsx", root), "utf8");
  const images = [...campGallery.matchAll(/image: "([^"]+)"/g)].map((match) => match[1]);
  assert.match(campPage, /<CampMemoryGallery \/>/);
  assert.equal(images.length, 21);
  assert.equal(new Set(images).size, images.length);
  assert.match(campGallery, /campMemories\.length} momentos/);
});

test("uses unique photos throughout the home page", async () => {
  const homePage = await readFile(new URL("app/page.tsx", root), "utf8");
  const rotatingHero = await readFile(new URL("app/components/rotating-hero.tsx", root), "utf8");
  const homePhotos = [...homePage.matchAll(/(?:image: |src=)[{]?"(\/assets\/inicio-rise-[^"]+)"/g)].map((match) => match[1]);
  const heroPhotos = [...rotatingHero.matchAll(/image: "(\/assets\/inicio-rise-[^"]+)"/g)].map((match) => match[1]);
  const photos = [...homePhotos, ...heroPhotos];
  assert.equal(photos.length, 9);
  assert.equal(new Set(photos).size, photos.length);
  assert.doesNotMatch(homePage, /encontro-rise-/);
  assert.doesNotMatch(rotatingHero, /encontro-rise-/);
});
