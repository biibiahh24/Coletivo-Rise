import { headers } from "next/headers";
import Link from "next/link";
import { CreditCard, Download, FileCheck2, LogOut, Search, ShieldCheck, Shirt, UsersRound } from "lucide-react";
import { redirect } from "next/navigation";
import { getAdminForRequest } from "@/lib/admin-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getRegistrationPrices } from "@/lib/registration-price";
import { AdminActions } from "./admin-actions";
import { AdminSectionTabs } from "./admin-section-tabs";
import { AdminSignOut } from "./admin-sign-out";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ view?: string; q?: string; status?: string }>;

type Registration = {
  id: number;
  protocol: string;
  full_name: string;
  age: number;
  guardian_name: string | null;
  phone: string;
  church: string;
  location: string;
  allergies: string | null;
  medication: string | null;
  dietary_restrictions: string | null;
  attended_before: string;
  shirt_size: string;
  payment_method: string;
  payment_status: string;
  registration_status: string;
  notes: string | null;
  receipt_key: string | null;
  created_at: number;
};
type RegistrationPayment = { entity_id: number; details: { amountCents?: number } | null };
type RegistrationCarnet = { registration_protocol: string; paid_amount_cents: number };

type ShirtOrder = {
  id: number;
  protocol: string;
  full_name: string;
  phone: string;
  edition: string;
  size: string;
  quantity: number;
  payment_method: string;
  payment_status: string;
  order_status: string;
  created_at: number;
};

type CarnetPlan = {
  id: string;
  registration_protocol: string;
  full_name: string;
  phone: string;
  total_amount_cents: number;
  paid_amount_cents: number;
  due_date: string;
  status: string;
  created_at: number;
  updated_at: number;
};

type CarnetPayment = { carnet_id: string; amount_cents: number; status: string; created_at: number };

// Keep production free of personal/demo records. Data is loaded from Supabase;
// empty fallbacks also make the admin panel safe in local development.
const demoRegistrations: Registration[] = [];
const demoShirts: ShirtOrder[] = [];
const demoCarnets: CarnetPlan[] = [];

function isLocalDevelopment(requestHeaders: Headers) {
  const host = (requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "")
    .split(",")[0]
    .trim()
    .split(":")[0];
  return process.env.NODE_ENV !== "production" && (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "terminal.local");
}

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })
    .format(new Date(timestamp * 1000));
}

function formatMoney(cents: number) {
  return `R$ ${(Math.max(0, cents) / 100).toFixed(2).replace(".", ",")}`;
}

function statusLabel(value: string) {
  return ({ pending: "Pendente", confirmed: "Confirmada", waitlist: "Lista de espera", cancelled: "Cancelada", separated: "Separado", delivered: "Entregue", partial: "Parcial", paid: "Pago", overdue: "Atrasado", refunded: "Estornado" } as Record<string, string>)[value] ?? value;
}

function hasPresskit(item: Registration) {
  const notes = (item.notes ?? "").toLocaleLowerCase("pt-BR");
  return notes.includes("presskit: sim") || notes.includes("presskit: em breve");
}

function getRegistrationPaidAmountCents(item: Registration, totalAmountCents: number, registrationPayments: RegistrationPayment[], registrationCarnets: RegistrationCarnet[]) {
  const adminPaidAmountCents = registrationPayments
    .filter((payment) => payment.entity_id === item.id)
    .reduce((total, payment) => total + (payment.details?.amountCents ?? 0), 0);
  const carnetPaidAmountCents = registrationCarnets.find((carnet) => carnet.registration_protocol === item.protocol)?.paid_amount_cents ?? 0;
  return Math.min(totalAmountCents, item.payment_method === "Carnê"
    ? carnetPaidAmountCents + adminPaidAmountCents
    : item.payment_status === "paid" && adminPaidAmountCents === 0 ? totalAmountCents : adminPaidAmountCents);
}

function matchesRegistrationFilter(item: Registration, filter: string, paidAmountCents = 0, totalAmountCents = 0) {
  const paymentStatus = item.payment_status.toLocaleLowerCase("pt-BR");
  const hasPayment = paidAmountCents > 0 || paymentStatus === "paid" || paymentStatus === "partial";
  if (filter === "payment_paid") return paymentStatus === "paid" || (totalAmountCents > 0 && paidAmountCents >= totalAmountCents);
  if (filter === "payment_partial") return paymentStatus === "partial" || (paidAmountCents > 0 && paidAmountCents < totalAmountCents);
  if (filter === "payment_any") return hasPayment;
  if (!filter) return true;
  return item.registration_status === filter;
}

export default async function AdminPage({ searchParams }: { searchParams: SearchParams }) {
  const requestHeaders = await headers();
  const localDemo = isLocalDevelopment(requestHeaders);
  const admin = localDemo
    ? { email: "demonstracao@localhost", displayName: "Equipe Rise" }
    : await getAdminForRequest(requestHeaders);
  if (!admin) redirect("/admin/login?next=/admin");

  const db = localDemo ? null : createSupabaseAdminClient();
  const params = await searchParams;
  const view = params.view === "shirts" ? "shirts" : params.view === "carnets" ? "carnets" : params.view === "registrations_presskit" ? "registrations_presskit" : params.view === "registrations_all" ? "registrations_all" : "registrations";
  const query = (params.q ?? "").trim().slice(0, 120);
  const filterStatus = (params.status ?? "").trim();
  const counts = localDemo
    ? {
        registrations: demoRegistrations.length,
        confirmed: demoRegistrations.filter((item) => item.registration_status === "confirmed").length,
        paid: demoRegistrations.filter((item) => item.payment_status === "paid").length,
        shirts: demoShirts.length,
        carnets: demoCarnets.length,
      }
    : await Promise.all([
        db!.from("camp_registrations").select("*", { count: "exact", head: true }),
        db!.from("camp_registrations").select("*", { count: "exact", head: true }).eq("registration_status", "confirmed"),
        db!.from("camp_registrations").select("*", { count: "exact", head: true }).eq("payment_status", "paid"),
        db!.from("shirt_orders").select("*", { count: "exact", head: true }),
        db!.from("carnet_plans").select("*", { count: "exact", head: true }),
      ]).then(([registrations, confirmed, paid, shirts, carnets]) => ({
        registrations: registrations.count ?? 0,
        confirmed: confirmed.count ?? 0,
        paid: paid.count ?? 0,
        shirts: shirts.count ?? 0,
        carnets: carnets.count ?? 0,
      }));

  let registrations: Registration[] = [];
  let registrationPayments: RegistrationPayment[] = [];
  let registrationCarnets: RegistrationCarnet[] = [];
  let registrationPrices = new Map<string, number>();
  let shirts: ShirtOrder[] = [];
  let carnets: CarnetPlan[] = [];
  let carnetPayments: CarnetPayment[] = [];
  if (view === "registrations" || view === "registrations_presskit" || view === "registrations_all") {
    if (localDemo) {
      const normalizedQuery = query.toLocaleLowerCase("pt-BR");
      registrations = demoRegistrations.filter((item) =>
        (view === "registrations_all" || (view === "registrations_presskit" ? hasPresskit(item) : !hasPresskit(item))) &&
        (!normalizedQuery || [item.full_name, item.protocol, item.phone].some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedQuery))) &&
        matchesRegistrationFilter(item, filterStatus),
      );
    } else {
      const request = db!.from("camp_registrations").select("*").order("created_at", { ascending: false }).limit(500);
      const result = await request;
      if (result.error) throw result.error;
      const normalizedQuery = query.toLocaleLowerCase("pt-BR");
      registrations = (result.data as Registration[]).filter((item) =>
        (view === "registrations_all" || (view === "registrations_presskit" ? hasPresskit(item) : !hasPresskit(item))) &&
        (!normalizedQuery || [item.full_name, item.protocol, item.phone].some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedQuery))));
      const registrationIds = registrations.map((item) => item.id);
      if (registrationIds.length) {
        const payments = await db!.from("admin_audit_logs").select("entity_id, details").eq("entity_type", "registration_payment").in("entity_id", registrationIds);
        if (payments.error) throw payments.error;
        registrationPayments = payments.data as RegistrationPayment[];

        const protocols = registrations.map((item) => item.protocol);
        const carnets = await db!.from("carnet_plans").select("registration_protocol, paid_amount_cents").in("registration_protocol", protocols);
        if (carnets.error) throw carnets.error;
        registrationCarnets = carnets.data as RegistrationCarnet[];
        registrationPrices = await getRegistrationPrices(protocols);
      }
      registrations = registrations.filter((item) => {
        const totalAmountCents = (registrationPrices.get(item.protocol) ?? (hasPresskit(item) ? 550 : item.notes?.startsWith("Inscrição com camiseta") ? 500 : 450)) * 100;
        const paidAmountCents = getRegistrationPaidAmountCents(item, totalAmountCents, registrationPayments, registrationCarnets);
        return matchesRegistrationFilter(item, filterStatus, paidAmountCents, totalAmountCents);
      });
    }
  } else if (view === "shirts") {
    if (localDemo) {
      const normalizedQuery = query.toLocaleLowerCase("pt-BR");
      shirts = demoShirts.filter((item) =>
        (!normalizedQuery || [item.full_name, item.protocol, item.phone].some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedQuery))) &&
        (!filterStatus || item.order_status === filterStatus),
      );
    } else {
      let request = db!.from("shirt_orders").select("*").order("created_at", { ascending: false }).limit(500);
      if (filterStatus) request = request.eq("order_status", filterStatus);
      const result = await request;
      if (result.error) throw result.error;
      const normalizedQuery = query.toLocaleLowerCase("pt-BR");
      shirts = (result.data as ShirtOrder[]).filter((item) => !normalizedQuery
        || [item.full_name, item.protocol, item.phone].some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedQuery)));
    }
  } else {
    if (localDemo) {
      const normalizedQuery = query.toLocaleLowerCase("pt-BR");
      carnets = demoCarnets.filter((item) =>
        (!normalizedQuery || [item.full_name, item.registration_protocol, item.phone].some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedQuery))) &&
        (!filterStatus || item.status === filterStatus),
      );
    } else {
      let request = db!.from("carnet_plans").select("id, registration_protocol, full_name, phone, total_amount_cents, paid_amount_cents, due_date, status, created_at, updated_at").order("created_at", { ascending: false }).limit(500);
      if (filterStatus) request = request.eq("status", filterStatus);
      const result = await request;
      if (result.error) throw result.error;
      const normalizedQuery = query.toLocaleLowerCase("pt-BR");
      carnets = (result.data as CarnetPlan[]).filter((item) => !normalizedQuery
        || [item.full_name, item.registration_protocol, item.phone].some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedQuery)));
      const ids = carnets.map((item) => item.id);
      if (ids.length) {
        const payments = await db!.from("carnet_payments").select("carnet_id, amount_cents, status, created_at").in("carnet_id", ids).order("created_at", { ascending: false });
        if (payments.error) throw payments.error;
        carnetPayments = payments.data as CarnetPayment[];
      }
    }
  }

  return (
    <main className="admin-page">
      <section className="admin-shell">
        <header className="admin-heading">
          <div>
            <p className="eyebrow">Painel protegido</p>
            <h1>Central Rise</h1>
            <p>Olá, {admin.displayName}. Acompanhe inscrições e pedidos sem depender da planilha.</p>
          </div>
          {localDemo
            ? <Link className="admin-signout" href="/"><LogOut /> Voltar ao site</Link>
            : <AdminSignOut />}
        </header>

        {localDemo && (
          <aside className="admin-demo-notice" role="status">
            <ShieldCheck />
            <div><strong>Modo de demonstração local</strong><span>Os registros abaixo são exemplos. As alterações e os comprovantes ficam desativados; o CSV pode ser baixado para teste.</span></div>
          </aside>
        )}

        <div className="admin-stats" aria-label="Resumo">
          <article><UsersRound /><span>Inscrições</span><strong>{Number(counts?.registrations ?? 0)}</strong></article>
          <article><FileCheck2 /><span>Confirmadas</span><strong>{Number(counts?.confirmed ?? 0)}</strong></article>
          <article><ShieldCheck /><span>Pagas</span><strong>{Number(counts?.paid ?? 0)}</strong></article>
          <article><Shirt /><span>Pedidos</span><strong>{Number(counts?.shirts ?? 0)}</strong></article>
          <article><CreditCard /><span>Carnês</span><strong>{Number(counts?.carnets ?? 0)}</strong></article>
        </div>

        <div className="admin-toolbar">
          <AdminSectionTabs view={view} />
          {localDemo
            ? <a className="admin-export" href={`/api/admin/demo-export?kind=${view === "shirts" ? "shirt" : view === "carnets" ? "carnet" : "registration"}`} download><Download /> Exportar CSV</a>
            : <a className="admin-export" href={`/api/admin/export?kind=${view === "shirts" ? "shirt" : view === "carnets" ? "carnet" : "registration"}`}><Download /> Exportar CSV</a>}
        </div>

        <form className="admin-filters" method="get">
          <input type="hidden" name="view" value={view} />
          <label><Search /><input name="q" defaultValue={query} placeholder="Buscar nome, protocolo ou telefone" /></label>
          <select name="status" defaultValue={filterStatus} aria-label="Filtrar por status">
            <option value="">Todos os status</option>
            {(view === "registrations" || view === "registrations_presskit" || view === "registrations_all"
              ? [["payment_paid", "Pagamento total"], ["payment_partial", "Pagamento parcial"], ["payment_any", "Todos com pagamento"], ["confirmed", "Confirmadas"], ["waitlist", "Lista de espera"], ["pending", "Pendentes"], ["cancelled", "Canceladas"]]
              : view === "shirts" ? [["pending", "Novo"], ["separated", "Separado"], ["delivered", "Entregue"], ["cancelled", "Cancelado"]]
              : [["pending", "Pendente"], ["paid", "Pago"], ["overdue", "Atrasado"]]
            ).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
          <button type="submit">Filtrar</button>
        </form>

        {view === "registrations" || view === "registrations_presskit" || view === "registrations_all" ? (
          <div className="admin-records">
            {registrations.length === 0 && <p className="admin-empty">Nenhuma inscrição encontrada.</p>}
            {registrations.map((item) => {
              const totalAmountCents = (registrationPrices.get(item.protocol) ?? (hasPresskit(item) ? 550 : item.notes?.startsWith("Inscrição com camiseta") ? 500 : 450)) * 100;
              const paidAmountCents = getRegistrationPaidAmountCents(item, totalAmountCents, registrationPayments, registrationCarnets);
              const remainingAmountCents = Math.max(0, totalAmountCents - paidAmountCents);
              return <article className="admin-record" key={item.id}>
                <div className="admin-record-main">
                  <div><span className={`status-badge status-${item.registration_status}`}>{statusLabel(item.registration_status)}</span><small>{item.protocol}</small></div>
                  <h2>{item.full_name}</h2>
                  <p>{item.age} anos · {item.church} · {item.location}</p>
                  <div className="admin-record-meta"><span>{item.phone}</span><span>Camiseta {item.shirt_size}</span><span>{item.payment_method} · {statusLabel(item.payment_status)}</span>{hasPresskit(item) && <span>Ingresso + presskit · R$ 550,00</span>}<span>{formatDate(item.created_at)}</span></div>
                  <div className="admin-financial-summary" aria-label={`Resumo financeiro de ${item.full_name}`}>
                    <span><small>Total</small><strong>{formatMoney(totalAmountCents)}</strong></span>
                    <span><small>Já pago</small><strong>{formatMoney(paidAmountCents)}</strong></span>
                    <span className={remainingAmountCents > 0 ? "is-due" : "is-paid"}><small>Devedor</small><strong>{formatMoney(remainingAmountCents)}</strong></span>
                  </div>
                </div>
                <AdminActions id={item.id} kind="registration" status={item.registration_status} paymentStatus={item.payment_status} paidAmountCents={paidAmountCents} editable={{ fullName: item.full_name, age: item.age, guardianName: item.guardian_name, phone: item.phone, church: item.church, location: item.location, allergies: item.allergies, medication: item.medication, dietaryRestrictions: item.dietary_restrictions, attendedBefore: item.attended_before, shirtSize: item.shirt_size, paymentMethod: item.payment_method, notes: item.notes }} demo={localDemo} />
                <details className="admin-details">
                  <summary>Ver informações de cuidado e observações</summary>
                  <dl>
                    <div><dt>Responsável</dt><dd>{item.guardian_name || "Não informado"}</dd></div>
                    <div><dt>Alergias</dt><dd>{item.allergies || "Nenhuma informada"}</dd></div>
                    <div><dt>Medicação</dt><dd>{item.medication || "Nenhuma informada"}</dd></div>
                    <div><dt>Restrição alimentar</dt><dd>{item.dietary_restrictions || "Nenhuma informada"}</dd></div>
                    <div><dt>Participou antes</dt><dd>{item.attended_before}</dd></div>
                    <div><dt>Observações</dt><dd>{item.notes || "Sem observações"}</dd></div>
                  </dl>
                  {item.receipt_key && <a className="receipt-link" href={`/api/admin/receipt?id=${item.id}`} target="_blank" rel="noreferrer">Abrir comprovante</a>}
                </details>
              </article>;
            })}
          </div>
        ) : view === "shirts" ? (
          <div className="admin-records">
            {shirts.length === 0 && <p className="admin-empty">Nenhum pedido encontrado.</p>}
            {shirts.map((item) => (
              <article className="admin-record" key={item.id}>
                <div className="admin-record-main">
                  <div><span className={`status-badge status-${item.order_status}`}>{statusLabel(item.order_status)}</span><small>{item.protocol}</small></div>
                  <h2>{item.full_name}</h2>
                  <p>{item.edition} · Tamanho {item.size} · {item.quantity} unidade(s)</p>
                  <div className="admin-record-meta"><span>{item.phone}</span><span>{item.payment_method} · {statusLabel(item.payment_status)}</span><span>{formatDate(item.created_at)}</span></div>
                </div>
                <AdminActions id={item.id} kind="shirt" status={item.order_status} paymentStatus={item.payment_status} editable={{ fullName: item.full_name, phone: item.phone, edition: item.edition, size: item.size, quantity: item.quantity, paymentMethod: item.payment_method }} demo={localDemo} />
              </article>
            ))}
          </div>
        ) : (
          <div className="admin-records">
            {carnets.length === 0 && <p className="admin-empty">Nenhum carnê encontrado.</p>}
            {carnets.map((item) => {
              const remaining = Math.max(0, item.total_amount_cents - item.paid_amount_cents);
              const payments = carnetPayments.filter((payment) => payment.carnet_id === item.id);
              const status = item.status === "pending" && new Date(`${item.due_date}T23:59:59-03:00`) < new Date() && remaining > 0 ? "overdue" : item.status;
              return <article className="admin-record" key={item.id}>
                <div className="admin-record-main">
                  <div><span className={`status-badge status-${status}`}>{statusLabel(status)}</span><small>{item.registration_protocol}</small></div>
                  <h2>{item.full_name}</h2>
                  <p>{item.phone} · Vencimento {new Intl.DateTimeFormat("pt-BR").format(new Date(`${item.due_date}T12:00:00`))}</p>
                  <div className="carnet-admin-summary"><span>Total: R$ {(item.total_amount_cents / 100).toFixed(2).replace(".", ",")}</span><span>Pago: R$ {(item.paid_amount_cents / 100).toFixed(2).replace(".", ",")}</span><span>Saldo: R$ {(remaining / 100).toFixed(2).replace(".", ",")}</span><span>{payments.length} pagamento(s)</span><span>{formatDate(item.created_at)}</span></div>
                </div>
                <details className="admin-details"><summary>Ver pagamentos</summary>{payments.length ? <ul>{payments.map((payment) => <li key={`${payment.carnet_id}-${payment.created_at}`}>R$ {(payment.amount_cents / 100).toFixed(2).replace(".", ",")} · {statusLabel(payment.status)} · {formatDate(payment.created_at)}</li>)}</ul> : <p>Nenhum pagamento registrado.</p>}</details>
              </article>;
            })}
          </div>
        )}
      </section>
    </main>
  );
}

