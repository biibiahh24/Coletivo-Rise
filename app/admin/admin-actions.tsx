"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle, Check, DollarSign, Edit3, LoaderCircle, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast, Toaster } from "sonner";

type RegistrationDetails = {
  fullName: string;
  age: number;
  guardianName: string | null;
  phone: string;
  church: string;
  location: string;
  allergies: string | null;
  medication: string | null;
  dietaryRestrictions: string | null;
  attendedBefore: string;
  shirtSize: string;
  paymentMethod: string;
  notes: string | null;
};

type ShirtDetails = {
  fullName: string;
  phone: string;
  edition: string;
  size: string;
  quantity: number;
  paymentMethod: string;
};

type Props = {
  id: number;
  kind: "registration" | "shirt";
  status: string;
  paymentStatus: string;
  paidAmountCents?: number;
  editable: RegistrationDetails | ShirtDetails;
  demo?: boolean;
};

const registrationStatuses = [
  ["pending", "Pendente"],
  ["confirmed", "Confirmada"],
  ["waitlist", "Lista de espera"],
  ["cancelled", "Cancelada"],
] as const;

const orderStatuses = [
  ["pending", "Novo"],
  ["separated", "Separado"],
  ["delivered", "Entregue"],
  ["cancelled", "Cancelado"],
] as const;

const paymentStatuses = [
  ["pending", "Pendente"],
  ["partial", "Parcial"],
  ["paid", "Pago"],
  ["refunded", "Estornado"],
] as const;

export function AdminActions({ id, kind, status, paymentStatus, paidAmountCents = 0, editable, demo = false }: Props) {
  const router = useRouter();
  const [nextStatus, setNextStatus] = useState(status);
  const [nextPayment, setNextPayment] = useState(paymentStatus);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Pix");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [addingPayment, setAddingPayment] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const registrationDetails = editable as RegistrationDetails;
  const shirtDetails = editable as ShirtDetails;
  const [registrationForm, setRegistrationForm] = useState({
    fullName: registrationDetails.fullName ?? "",
    age: String(registrationDetails.age ?? ""),
    guardianName: registrationDetails.guardianName ?? "",
    phone: registrationDetails.phone ?? "",
    church: registrationDetails.church ?? "",
    location: registrationDetails.location ?? "",
    allergies: registrationDetails.allergies ?? "",
    medication: registrationDetails.medication ?? "",
    dietaryRestrictions: registrationDetails.dietaryRestrictions ?? "",
    attendedBefore: registrationDetails.attendedBefore ?? "Não",
    shirtSize: registrationDetails.shirtSize ?? "Sem camiseta",
    paymentMethod: registrationDetails.paymentMethod ?? "PIX",
    notes: registrationDetails.notes ?? "",
  });
  const [shirtForm, setShirtForm] = useState({
    fullName: shirtDetails.fullName ?? "",
    phone: shirtDetails.phone ?? "",
    edition: shirtDetails.edition ?? "Camiseta Rise — Levanta-te Off-white",
    size: shirtDetails.size ?? "M",
    quantity: String(shirtDetails.quantity ?? 1),
    paymentMethod: shirtDetails.paymentMethod ?? "PIX",
  });

  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/admin/records", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "registration"
          ? { kind, id, status: nextStatus, paymentStatus: nextPayment, ...registrationForm, age: Number(registrationForm.age) }
          : { kind, id, status: nextStatus, paymentStatus: nextPayment, ...shirtForm, quantity: Number(shirtForm.quantity) }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Não foi possível atualizar.");
      toast.success("Registro atualizado.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar.");
    } finally {
      setSaving(false);
    }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingEdit(true);
    try {
      const body = kind === "registration"
        ? { kind, id, status: nextStatus, paymentStatus: nextPayment, ...registrationForm, age: Number(registrationForm.age) }
        : { kind, id, status: nextStatus, paymentStatus: nextPayment, ...shirtForm, quantity: Number(shirtForm.quantity) };
      const response = await fetch("/api/admin/records", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Não foi possível editar o registro.");
      toast.success("Informações atualizadas.");
      setEditOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível editar o registro.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function remove() {
    setConfirmOpen(true);
  }

  async function addPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amountCents = Math.round(Number(paymentAmount.replace(",", ".")) * 100);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      toast.error("Informe um valor de pagamento válido.");
      return;
    }
    setAddingPayment(true);
    try {
      const response = await fetch("/api/admin/registration-payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ registrationId: id, amountCents, paymentMethod, notes: paymentNotes }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Não foi possível registrar o pagamento.");
      toast.success("Pagamento adicionado à inscrição.");
      setPaymentOpen(false); setPaymentAmount(""); setPaymentNotes(""); router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível registrar o pagamento.");
    } finally { setAddingPayment(false); }
  }

  async function confirmRemove() {
    setDeleting(true);
    try {
      const response = await fetch("/api/admin/records", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Não foi possível apagar.");
      toast.success("Registro apagado.");
      setConfirmOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível apagar.");
    } finally { setDeleting(false); }
  }

  const statuses = kind === "registration" ? registrationStatuses : orderStatuses;
  const changed = nextStatus !== status || nextPayment !== paymentStatus;

  return (
    <div className="admin-actions">
      <Toaster richColors position="top-center" />
      <label>
        <span>Status</span>
        <select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} disabled={demo}>
          {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>
        <span>Pagamento</span>
        <select value={nextPayment} onChange={(event) => setNextPayment(event.target.value)} disabled={demo}>
          {paymentStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {kind === "registration" && <button type="button" className="admin-payment-button" onClick={() => setPaymentOpen(true)} disabled={demo || addingPayment}>
        <DollarSign /> Adicionar pagamento
      </button>}
      <button type="button" className="admin-edit-button" onClick={() => setEditOpen(true)} disabled={demo || savingEdit}>
        <Edit3 /> Editar informações
      </button>
      <button type="button" onClick={save} disabled={demo || !changed || saving} aria-label={demo ? "Alterações desativadas na demonstração" : "Salvar alterações"}>
        {saving ? <LoaderCircle className="spinner" /> : <Check />}
      </button>
      <button className="admin-delete-button" type="button" onClick={remove} disabled={demo || saving || deleting} aria-label={demo ? "Exclusão desativada na demonstração" : "Apagar registro"}>
        {deleting ? <LoaderCircle className="spinner" /> : <Trash2 />}
      </button>
      {editOpen && (
        <div className="admin-confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingEdit) setEditOpen(false); }}>
          <form className="admin-confirm-dialog admin-edit-dialog" onSubmit={saveEdit}>
            <div className="admin-confirm-icon admin-edit-icon"><Edit3 /></div>
            <h2>Editar informações</h2>
            <p>Atualize os dados deste {kind === "registration" ? "participante" : "pedido"}.</p>
            {kind === "registration" ? (
              <div className="admin-edit-grid">
                <label><span>Nome completo *</span><input required maxLength={120} value={registrationForm.fullName} onChange={(event) => setRegistrationForm((current) => ({ ...current, fullName: event.target.value }))} /></label>
                <label><span>Idade *</span><input required type="number" min={10} max={99} value={registrationForm.age} onChange={(event) => setRegistrationForm((current) => ({ ...current, age: event.target.value }))} /></label>
                <label><span>Responsável</span><input maxLength={120} value={registrationForm.guardianName} onChange={(event) => setRegistrationForm((current) => ({ ...current, guardianName: event.target.value }))} /></label>
                <label><span>Telefone / WhatsApp *</span><input required inputMode="numeric" maxLength={11} value={registrationForm.phone} onChange={(event) => setRegistrationForm((current) => ({ ...current, phone: event.target.value.replace(/\D/g, "").slice(0, 11) }))} /></label>
                <label><span>Igreja *</span><input required maxLength={120} value={registrationForm.church} onChange={(event) => setRegistrationForm((current) => ({ ...current, church: event.target.value }))} /></label>
                <label><span>Cidade / Bairro *</span><input required maxLength={160} value={registrationForm.location} onChange={(event) => setRegistrationForm((current) => ({ ...current, location: event.target.value }))} /></label>
                <label><span>Já participou antes?</span><select value={registrationForm.attendedBefore} onChange={(event) => setRegistrationForm((current) => ({ ...current, attendedBefore: event.target.value }))}><option>Sim</option><option>Não</option></select></label>
                <label><span>Tamanho da camiseta</span><select value={registrationForm.shirtSize} onChange={(event) => setRegistrationForm((current) => ({ ...current, shirtSize: event.target.value }))}>{["Sem camiseta", "PP", "P", "M", "G", "GG", "XG"].map((size) => <option key={size}>{size}</option>)}</select></label>
                <label><span>Forma de pagamento</span><select value={registrationForm.paymentMethod} onChange={(event) => setRegistrationForm((current) => ({ ...current, paymentMethod: event.target.value }))}>{["PIX", "Cartão", "Dinheiro", "Carnê"].map((method) => <option key={method}>{method}</option>)}</select></label>
                <label><span>Alergias</span><input maxLength={300} value={registrationForm.allergies} onChange={(event) => setRegistrationForm((current) => ({ ...current, allergies: event.target.value }))} /></label>
                <label><span>Uso de medicação</span><input maxLength={300} value={registrationForm.medication} onChange={(event) => setRegistrationForm((current) => ({ ...current, medication: event.target.value }))} /></label>
                <label><span>Restrição alimentar</span><input maxLength={300} value={registrationForm.dietaryRestrictions} onChange={(event) => setRegistrationForm((current) => ({ ...current, dietaryRestrictions: event.target.value }))} /></label>
                <label className="admin-edit-wide"><span>Observações / detalhes</span><textarea maxLength={1000} rows={4} value={registrationForm.notes} onChange={(event) => setRegistrationForm((current) => ({ ...current, notes: event.target.value }))} /></label>
              </div>
            ) : (
              <div className="admin-edit-grid">
                <label><span>Nome completo *</span><input required maxLength={120} value={shirtForm.fullName} onChange={(event) => setShirtForm((current) => ({ ...current, fullName: event.target.value }))} /></label>
                <label><span>Telefone / WhatsApp *</span><input required inputMode="numeric" maxLength={11} value={shirtForm.phone} onChange={(event) => setShirtForm((current) => ({ ...current, phone: event.target.value.replace(/\D/g, "").slice(0, 11) }))} /></label>
                <label className="admin-edit-wide"><span>Produto</span><select value={shirtForm.edition} onChange={(event) => setShirtForm((current) => ({ ...current, edition: event.target.value }))}>{["Camiseta Rise — Levanta-te Off-white", "Camiseta Rise — Levanta-te Roxa", "Camiseta Rise — Geração que se levanta", "Presskit Rise"].map((edition) => <option key={edition}>{edition}</option>)}</select></label>
                <label><span>Tamanho</span><select value={shirtForm.size} onChange={(event) => setShirtForm((current) => ({ ...current, size: event.target.value }))}>{["P", "M", "G", "GG"].map((size) => <option key={size}>{size}</option>)}</select></label>
                <label><span>Quantidade</span><input required type="number" min={1} max={20} value={shirtForm.quantity} onChange={(event) => setShirtForm((current) => ({ ...current, quantity: event.target.value }))} /></label>
                <label><span>Forma de pagamento</span><select value={shirtForm.paymentMethod} onChange={(event) => setShirtForm((current) => ({ ...current, paymentMethod: event.target.value }))}>{["PIX", "Cartão", "Dinheiro"].map((method) => <option key={method}>{method}</option>)}</select></label>
              </div>
            )}
            <div className="admin-confirm-actions"><button type="button" className="admin-confirm-cancel" onClick={() => setEditOpen(false)} disabled={savingEdit}>Cancelar</button><button type="submit" className="admin-confirm-delete" disabled={savingEdit}>{savingEdit ? <LoaderCircle className="spinner" /> : "Salvar informações"}</button></div>
          </form>
        </div>
      )}
      {confirmOpen && (
        <div className="admin-confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setConfirmOpen(false); }}>
          <section className="admin-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby={`delete-title-${kind}-${id}`}>
            <div className="admin-confirm-icon"><AlertTriangle /></div>
            <h2 id={`delete-title-${kind}-${id}`}>Apagar registro?</h2>
            <p>Esta ação remove permanentemente a requisição e não pode ser desfeita.</p>
            <div className="admin-confirm-actions">
              <button type="button" className="admin-confirm-cancel" onClick={() => setConfirmOpen(false)} disabled={deleting}>Cancelar</button>
              <button type="button" className="admin-confirm-delete" onClick={confirmRemove} disabled={deleting}>{deleting ? <LoaderCircle className="spinner" /> : "Apagar"}</button>
            </div>
          </section>
        </div>
      )}
      {paymentOpen && (
        <div className="admin-confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !addingPayment) setPaymentOpen(false); }}>
          <form className="admin-confirm-dialog admin-payment-dialog" onSubmit={addPayment}>
            <div className="admin-confirm-icon"><DollarSign /></div>
            <h2>Adicionar pagamento</h2>
            <p>Já registrado: R$ {(paidAmountCents / 100).toFixed(2).replace(".", ",")}</p>
            <label><span>Valor pago</span><input required inputMode="decimal" placeholder="0,00" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>
            <label><span>Método</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option>Pix</option><option>Mercado Pago</option><option>Dinheiro</option><option>Transferência</option><option>Cartão</option><option>Outro</option></select></label>
            <label><span>Observação (opcional)</span><textarea maxLength={300} value={paymentNotes} onChange={(event) => setPaymentNotes(event.target.value)} /></label>
            <div className="admin-confirm-actions"><button type="button" className="admin-confirm-cancel" onClick={() => setPaymentOpen(false)} disabled={addingPayment}>Cancelar</button><button type="submit" className="admin-confirm-delete" disabled={addingPayment}>{addingPayment ? <LoaderCircle className="spinner" /> : "Registrar"}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}

