"use client";

import { useEffect, useMemo, useState } from "react";
import { LoaderCircle } from "lucide-react";

const MIN_PAYMENT_CENTS = 10_000;
const WHATSAPP_NUMBER = "5511971590456";

type PaymentSummary = { totalAmountCents: number; paidAmountCents: number; remainingAmountCents: number; paymentMethod: string };
type Registration = { full_name: string; protocol: string; registration_status: string; payment_status: string; payment_method: string; shirt_size: string; notes: string | null; created_at: number; paymentSummary?: PaymentSummary; carnet?: { totalAmountCents: number; paidAmountCents: number; remainingAmountCents: number; dueDate: string; status: string; url: string } };
const labels: Record<string, string> = { pending: "Em análise", confirmed: "Confirmada", waitlist: "Lista de espera", cancelled: "Cancelada", paid: "Pago", partial: "Pagamento parcial", overdue: "Pagamento atrasado" };
function label(value: string) { return labels[value] ?? value; }
function hasPresskit(notes: string | null) { return (notes ?? "").toLocaleLowerCase("pt-BR").includes("presskit: sim"); }
function money(cents: number) { return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function formatInputAmount(cents: number) { return (cents / 100).toFixed(2).replace(".", ","); }
function parseInputAmount(value: string) {
  const trimmed = value.trim().replace(/\s/g, "");
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

export function RegistrationLookupPortal({ token }: { token: string }) {
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [paying, setPaying] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentError, setPaymentError] = useState("");

  useEffect(() => {
    if (!token) return;
    fetch(`/api/inscricoes/${encodeURIComponent(token)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Inscrição não encontrada.");
        return response.json() as Promise<Registration>;
      })
      .then((data) => {
        setRegistration(data);
        if (data.paymentSummary) setPaymentAmount(formatInputAmount(data.paymentSummary.remainingAmountCents));
      })
      .catch(() => setRegistration(null))
      .finally(() => setLoading(false));
  }, [token]);

  const summary = registration?.paymentSummary;
  const progress = useMemo(() => summary ? Math.min(100, Math.round((summary.paidAmountCents / Math.max(summary.totalAmountCents, 1)) * 100)) : 0, [summary]);
  function validatePaymentAmount() {
    if (!summary) return null;
    const selectedAmount = parseInputAmount(paymentAmount);
    const minimum = Math.min(MIN_PAYMENT_CENTS, summary.remainingAmountCents);
    if (!selectedAmount || selectedAmount < minimum || selectedAmount > summary.remainingAmountCents) {
      setPaymentError(summary.remainingAmountCents < MIN_PAYMENT_CENTS ? `Informe o saldo restante de ${money(summary.remainingAmountCents)}.` : "Escolha no mínimo R$ 100,00 e no máximo o saldo restante.");
      return null;
    }
    setPaymentError("");
    return selectedAmount;
  }

  async function paySelectedAmount() {
    if (!registration || !summary) return;
    const selectedAmount = validatePaymentAmount();
    if (!selectedAmount) return;
    if (registration.payment_method === "Dinheiro") {
      const message = `Olá, equipe Rise! Quero pagar ${money(selectedAmount)} em dinheiro pela inscrição ${registration.protocol}.`;
      window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
      return;
    }
    setPaying(true);
    try {
      const response = await fetch("/api/mercadopago/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "registration", protocol: registration.protocol, pagamento: registration.payment_method === "Cartão" ? "Cartão" : "PIX", amountCents: selectedAmount }) });
      const result = await response.json() as { checkoutUrl?: string; error?: string };
      if (!response.ok || !result.checkoutUrl) throw new Error(result.error ?? "Não foi possível abrir o pagamento.");
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Não foi possível abrir o pagamento.");
      setPaying(false);
    }
  }

  return <main className="form-page"><section className="section-shell form-shell carnet-shell"><span className="eyebrow">Minha inscrição Rise</span>{!token ? <><h1>Acompanhe sua inscrição.</h1><p>Use o botão “Minha inscrição” no menu e informe o telefone usado no cadastro.</p></> : loading ? <p><LoaderCircle className="spinner" /> Consultando inscrição...</p> : !registration ? <><h1>Inscrição não encontrada.</h1><p>Confira o telefone informado ou fale com a equipe pelo WhatsApp.</p></> : <><h1>Olá, {registration.full_name.split(" ")[0]}.</h1><p>Protocolo <strong>{registration.protocol}</strong></p><div className="registration-status-card"><div><span>Status da inscrição</span><strong>{label(registration.registration_status)}</strong></div><div><span>Pagamento</span><strong>{label(registration.payment_status)} · {registration.payment_method}</strong></div><div><span>Ingresso</span><strong>{hasPresskit(registration.notes) ? "Com presskit" : registration.shirt_size !== "Sem camiseta" ? "Com camiseta" : "Inscrição"}</strong></div></div>{summary && <div className="registration-payment-card"><div className="registration-payment-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={`${progress}% do pagamento concluído`}><div className="registration-progress-track"><div className="registration-progress-fill" style={{ width: `${progress}%` }} /></div><div className="registration-progress-caption"><span>{money(summary.paidAmountCents)}</span><strong>{progress}% pago</strong><span>{money(summary.totalAmountCents)}</span></div></div>{summary.remainingAmountCents > 0 && <div className="registration-payment-actions">{!registration.carnet && <label className="registration-payment-amount"><span>Quanto deseja pagar agora?</span><input inputMode="decimal" value={paymentAmount} onChange={(event) => { setPaymentAmount(event.target.value); setPaymentError(""); }} aria-describedby="registration-payment-help" /><small id="registration-payment-help">Mínimo de R$ 100,00 ou o saldo restante, quando menor.</small></label>}{registration.carnet ? <a className="button button-orange" href={registration.carnet.url}>Escolher valor no carnê</a> : registration.payment_method === "Dinheiro" ? <button className="button button-orange registration-pay-button" type="button" onClick={paySelectedAmount}>Avisar pagamento em dinheiro</button> : <button className="button button-orange registration-pay-button" type="button" onClick={paySelectedAmount} disabled={paying}>{paying ? <><LoaderCircle className="spinner" /> Abrindo Mercado Pago...</> : "Pagar valor escolhido"}</button>}</div>}{paymentError && <p className="carnet-lookup-error" role="alert">{paymentError}</p>}</div>}<p className="registration-lookup-note">Os valores são consultados no servidor. Se precisar alterar alguma informação, entre em contato com a equipe Rise pelo WhatsApp informado no site.</p></>}</section></main>;
}
