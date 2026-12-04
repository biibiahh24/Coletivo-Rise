"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleDollarSign, HeartPulse, LoaderCircle, Send, Shirt, UserRound, X } from "lucide-react";
import { toast, Toaster } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TurnstileWidget } from "./turnstile-widget";

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler o comprovante."));
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(file);
  });
}

export function RegistrationForm({ initialLote = "", initialPresskit = "", initialComCamiseta = "" }: { initialLote?: string; initialPresskit?: string; initialComCamiseta?: string }) {
  const [participou, setParticipou] = useState("");
  const [idade, setIdade] = useState("");
  const [camiseta, setCamiseta] = useState("");
  const [corCamiseta, setCorCamiseta] = useState("");
  const [inscricaoComCamiseta, setInscricaoComCamiseta] = useState(initialComCamiseta);
  const [lote, setLote] = useState(initialLote);
  const [pagamento, setPagamento] = useState("");
  const [presskit, setPresskit] = useState(initialPresskit);
  const [confirmed, setConfirmed] = useState(false);
  const [submissionConfirmed, setSubmissionConfirmed] = useState(false);
  const [carnetUrl, setCarnetUrl] = useState("");
  const [activeSection, setActiveSection] = useState(1);
  const [sending, setSending] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [resetSignal, setResetSignal] = useState(0);
  const [validationNotice, setValidationNotice] = useState<Array<{ label: string; section: 1 | 2 | 3 }>>([]);
  const idempotencyKey = useRef<string | null>(null);
  const validationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleToken = useCallback((token: string) => setTurnstileToken(token), []);

  useEffect(() => () => {
    if (validationTimer.current) clearTimeout(validationTimer.current);
  }, []);

  function showValidationNotice(items: Array<{ label: string; section: 1 | 2 | 3 }>) {
    setValidationNotice(items);
    if (validationTimer.current) clearTimeout(validationTimer.current);
    validationTimer.current = setTimeout(() => setValidationNotice([]), 4800);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/form-config", { cache: "no-store" }).then((response) => response.json() as Promise<{ currentLote?: string }>).then((config) => {
      if (active && config.currentLote) setLote(config.currentLote);
    }).catch(() => { /* Keep the server-rendered fallback while the API is unavailable. */ });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.value === "pay-now" ? "pay-now" : "pay-later";
    const form = event.currentTarget;
    const formData = new FormData(form);
    const text = (name: string) => String(formData.get(name) ?? "").trim();
    const ageValue = Number(idade);
    const phoneValue = text("telefone").replace(/\D/g, "");
    const missing: Array<{ label: string; section: 1 | 2 | 3 }> = [];
    if (!text("nome")) missing.push({ label: "Nome completo", section: 1 });
    if (!idade) missing.push({ label: "Idade", section: 1 });
    if (!text("responsavel") && ageValue >= 10 && ageValue < 18) missing.push({ label: "Responsável pelo menor de idade", section: 1 });
    if (!phoneValue) missing.push({ label: "Telefone / WhatsApp", section: 1 });
    else if (phoneValue.length < 10 || phoneValue.length > 11) missing.push({ label: "Telefone / WhatsApp com DDD", section: 1 });
    if (!text("igreja")) missing.push({ label: "Igreja", section: 1 });
    if (!text("endereco")) missing.push({ label: "Cidade / Bairro", section: 1 });
    if (idade && (ageValue < 10 || ageValue > 99)) missing.push({ label: "Idade entre 10 e 99 anos", section: 1 });
    if (!participou) missing.push({ label: "Já participou antes?", section: 3 });
    if (!inscricaoComCamiseta) missing.push({ label: "Adicionar camiseta?", section: 3 });
    if ((inscricaoComCamiseta === "Sim" || presskit === "Sim") && !camiseta) missing.push({ label: "Tamanho da camiseta", section: 3 });
    if ((inscricaoComCamiseta === "Sim" || presskit === "Sim") && !corCamiseta) missing.push({ label: "Cor da camiseta", section: 3 });
    if (!lote) missing.push({ label: "Lote da inscrição (aguarde o carregamento)", section: 3 });
    if (!pagamento) missing.push({ label: "Forma de pagamento", section: 3 });
    if (!presskit) missing.push({ label: "Adicionar presskit?", section: 3 });
    if (!confirmed) missing.push({ label: "Confirmação das informações e política de privacidade", section: 3 });
    if (!turnstileToken) missing.push({ label: "Verificação de segurança", section: 3 });
    if (missing.length) {
      setActiveSection(missing[0].section);
      showValidationNotice(missing);
      return;
    }
    if (intent === "pay-now" && pagamento !== "PIX" && pagamento !== "Cartão" && pagamento !== "Carnê") {
      toast.error("Para pagar agora, selecione PIX ou Cartão em forma de pagamento.");
      return;
    }
    const file = formData.get("comprovante");
    if (file instanceof File && file.size > 5 * 1024 * 1024) {
      toast.error("O comprovante deve ter no máximo 5 MB.");
      return;
    }

    setSending(true);
    try {
      const comprovanteBase64 = file instanceof File && file.size ? await fileToBase64(file) : "";
      const data = {
        kind: "registration",
        idempotencyKey: idempotencyKey.current ?? (idempotencyKey.current = crypto.randomUUID()),
        turnstileToken,
        website: text("website"),
        consent: confirmed,
        privacyVersion: "2026-11",
        nome: text("nome"),
        idade: text("idade"),
        responsavel: text("responsavel"),
        telefone: text("telefone"),
        igreja: text("igreja"),
        endereco: text("endereco"),
        alergias: text("alergias"),
        medicacao: text("medicacao"),
        restricao: text("restricao"),
        participou,
        inscricaoComCamiseta,
        camiseta,
        corCamiseta,
        pagamento,
        presskit,
        comprovanteBase64,
        comprovanteTipo: file instanceof File ? file.type : "",
        comprovanteNome: file instanceof File ? file.name : "",
        obs: `${lote ? `Lote: ${lote}. ` : ""}${text("obs")}`,
      };

      const response = await fetch("/api/submissions", {
        method: "POST",
        body: JSON.stringify(data),
        headers: { "Content-Type": "application/json" },
      });
      const result = await response.json() as { protocol?: string; carnetUrl?: string; error?: string; receiptWarning?: boolean };
      if (!response.ok || !result.protocol) throw new Error(result.error ?? "A inscrição não foi enviada.");
      idempotencyKey.current = null;
      if (result.carnetUrl) setCarnetUrl(result.carnetUrl);
      if (intent === "pay-now" && result.protocol && pagamento !== "Carnê") {
        const checkoutResponse = await fetch("/api/mercadopago/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "registration", protocol: result.protocol, pagamento, lote: lote.startsWith("10 primeiras") ? "primeiras" : "proximas", inscricaoComCamiseta, presskit }),
        });
        const checkout = await checkoutResponse.json() as { checkoutUrl?: string; error?: string };
        if (!checkoutResponse.ok || !checkout.checkoutUrl) throw new Error(checkout.error ?? "A inscrição foi salva, mas não foi possível abrir o pagamento.");
        window.location.assign(checkout.checkoutUrl);
        return;
      }
      setValidationNotice([]);
      setSubmissionConfirmed(true);
      toast.success(`Inscrição confirmada! Protocolo: ${result.protocol}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não conseguimos enviar agora. Tente novamente ou fale com a equipe pelo WhatsApp.");
      setResetSignal((value) => value + 1);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Toaster richColors position="top-center" />
      {validationNotice.length > 0 && <div className="registration-validation-notice" role="alert" aria-live="assertive">
        <div className="registration-validation-icon"><AlertTriangle size={20} /></div>
        <div className="registration-validation-copy"><strong>Revise sua inscrição</strong><span>Falta preencher:</span><ul>{validationNotice.map((item) => <li key={`${item.section}-${item.label}`}>{item.label}</li>)}</ul></div>
        <button type="button" className="registration-validation-close" aria-label="Fechar aviso" onClick={() => setValidationNotice([])}><X size={18} /></button>
      </div>}
      {submissionConfirmed && <div className="submission-success" role="status"><CheckCircle2 size={24} /><div><strong>Inscrição confirmada</strong><span>Recebemos seus dados. A equipe Rise foi notificada no Telegram.</span>{carnetUrl && <a className="button button-outline-orange" href={carnetUrl}>Acessar meu carnê</a>}</div></div>}
      <form className="registration-form" onSubmit={handleSubmit} noValidate>
        <label className="form-honeypot" aria-hidden="true">Não preencha este campo<Input name="website" tabIndex={-1} autoComplete="off" /></label>
        <aside className="registration-progress" aria-label="Etapas da inscrição">
          <div className="registration-brand">COLETIVO <strong>RISE</strong><small>CAMP 2027</small></div>
          <ol>
            {["Dados pessoais", "Saúde e cuidado", "Preferências e pagamento"].map((label, index) => (
              <li key={label} className={activeSection === index + 1 ? "is-active" : ""}>
                <button type="button" onClick={() => setActiveSection(index + 1)} aria-current={activeSection === index + 1 ? "step" : undefined}>
                  <span>{String(index + 1).padStart(2, "0")}</span><strong>{label}</strong>
                </button>
              </li>
            ))}
          </ol>
          <div className="registration-verse">LEVANTA-TE<br />E RESPLANDECE<small>ISAÍAS 60:1</small></div>
        </aside>
        <div className="registration-main">
          <header className="registration-heading"><span className="eyebrow">Inscrição Rise Camp 2027</span><h1>Conte um pouco<br />sobre você.</h1><p>Faça sua inscrição no Coletivo Rise Camp 2027.</p></header>
        <fieldset className={activeSection === 1 ? "registration-section" : "registration-section is-hidden"}>
          <legend><span>01</span><UserRound /> Dados pessoais</legend>
          <div className="form-grid">
            <label className="field field-wide"><span>Nome completo *</span><Input name="nome" autoComplete="name" required placeholder="Seu nome e sobrenome" /></label>
            <label className="field"><span>Idade *</span><Input name="idade" type="number" min="10" max="99" value={idade} onChange={(event) => setIdade(event.target.value)} required placeholder="Ex.: 18" /></label>
            <label className="field"><span>Responsável{idade && Number(idade) < 18 ? " *" : ""}</span><Input name="responsavel" required={Boolean(idade) && Number(idade) < 18} placeholder={idade && Number(idade) < 18 ? "Nome do responsável (obrigatório)" : "Nome do responsável"} /></label>
            <label className="field"><span>Telefone / WhatsApp *</span><Input name="telefone" type="tel" inputMode="numeric" maxLength={11} autoComplete="tel" required placeholder="11999999999" /></label>
            <label className="field"><span>Igreja *</span><Input name="igreja" required placeholder="Nome da igreja" /></label>
            <label className="field field-wide"><span>Cidade / Bairro *</span><Input name="endereco" required placeholder="Ex.: São Paulo — Jardim Peri" /></label>
          </div>
        </fieldset>

        <fieldset className={activeSection === 2 ? "registration-section" : "registration-section is-hidden"}>
          <legend><span>02</span><HeartPulse /> Saúde e cuidado</legend>
          <p className="fieldset-note">Essas informações ajudam a equipe a preparar uma experiência segura.</p>
          <div className="form-grid">
            <label className="field"><span>Alergias</span><Input name="alergias" placeholder="Se não tiver, escreva nenhuma" /></label>
            <label className="field"><span>Uso de medicação</span><Input name="medicacao" placeholder="Nome e horário" /></label>
            <label className="field field-wide"><span>Restrição alimentar</span><Input name="restricao" placeholder="Ex.: lactose, glúten..." /></label>
          </div>
        </fieldset>

        <fieldset className={activeSection === 3 ? "registration-section" : "registration-section is-hidden"}>
          <legend><span>03</span><Shirt /> Preferências e pagamento</legend>
          <div className="form-grid">
            <label className="field"><span>Já participou antes? *</span>
              <Select value={participou} onValueChange={setParticipou} required>
                <SelectTrigger className="form-select"><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent><SelectItem value="Sim">Sim</SelectItem><SelectItem value="Não">Não</SelectItem></SelectContent>
              </Select>
            </label>
            <label className="field"><span>{presskit === "Sim" ? "Camiseta incluída no presskit" : "Adicionar camiseta? *"}</span>
              <Select value={inscricaoComCamiseta} onValueChange={(value) => { if (presskit === "Sim") return; setInscricaoComCamiseta(value); if (value === "Não") { setCamiseta(""); setCorCamiseta(""); } }} required>
                <SelectTrigger className="form-select" disabled={presskit === "Sim"}><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent><SelectItem value="Não">Não — inscrição por R$ 450,00</SelectItem><SelectItem value="Sim">Sim — inscrição com camiseta por R$ 500,00</SelectItem></SelectContent>
              </Select>
              {presskit === "Sim" && <small className="field-help">A camiseta já está incluída no ingresso com presskit de R$ 550,00.</small>}
            </label>
            {inscricaoComCamiseta === "Sim" && <label className="field"><span>Tamanho da camiseta *</span>
              <Select value={camiseta} onValueChange={setCamiseta} required>
                <SelectTrigger className="form-select"><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent>{["PP", "P", "M", "G", "GG", "XG"].map((size) => <SelectItem value={size} key={size}>{size}</SelectItem>)}</SelectContent>
              </Select>
            </label>}
            {inscricaoComCamiseta === "Sim" && <label className="field"><span>Cor da camiseta *</span>
              <Select value={corCamiseta} onValueChange={setCorCamiseta} required>
                <SelectTrigger className="form-select"><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent><SelectItem value="Off-white">Off-white</SelectItem><SelectItem value="Roxa">Roxa</SelectItem></SelectContent>
              </Select>
            </label>}
            <label className="field"><span>Lote da inscrição *</span>
              <div className="form-select lote-readonly" aria-live="polite">{lote || "Calculando lote atual..."}</div>
            </label>
            <label className="field"><span>Forma de pagamento *</span>
              <Select value={pagamento} onValueChange={setPagamento} required>
                <SelectTrigger className="form-select"><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent>{["PIX", "Cartão", "Dinheiro", "Carnê"].map((method) => <SelectItem value={method} key={method}>{method}</SelectItem>)}</SelectContent>
              </Select>
            </label>
            <label className="field"><span>Adicionar presskit? *</span>
              <Select value={presskit} onValueChange={(value) => { setPresskit(value); if (value === "Sim") setInscricaoComCamiseta("Sim"); }} required>
                <SelectTrigger className="form-select"><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent><SelectItem value="Não">Não, sem presskit</SelectItem><SelectItem value="Sim">Sim — ingresso com presskit por R$ 550,00</SelectItem></SelectContent>
              </Select>
            </label>
            <label className="field"><span>Comprovante (opcional, caso já tenha pago)</span><Input name="comprovante" type="file" accept="image/*,application/pdf" /></label>
            <label className="field field-wide"><span>Observações adicionais</span><Textarea name="obs" rows={4} maxLength={1000} placeholder="Somente informações necessárias para o cuidado no evento. Não informe documentos, senhas ou outros dados sensíveis." /></label>
          </div>
        </fieldset>

        <div className="form-confirm">
          <Checkbox id="confirmacao" checked={confirmed} onCheckedChange={(value) => setConfirmed(Boolean(value))} />
          <label htmlFor="confirmacao">Confirmo que as informações são verdadeiras, li a <a href="/privacidade" target="_blank" rel="noreferrer">Política de Privacidade</a> e autorizo o tratamento necessário para organizar o evento, cuidar do participante, processar pagamentos e enviar comunicações sobre esta inscrição. Se o participante for menor, declaro ser o responsável legal ou ter autorização do responsável legal para realizar o cadastro.</label>
        </div>

        <TurnstileWidget action="registration" onToken={handleToken} resetSignal={resetSignal} />

        <div className="form-submit-row">
          <div><CircleDollarSign /><span>Escolha pagar agora com PIX ou cartão, ou envie a inscrição para pagar depois.</span></div>
          <div className="form-submit-actions">
            <button className="button button-outline-orange" name="submitIntent" value="pay-later" type="submit" disabled={sending || !turnstileToken}>
              {sending ? <><LoaderCircle className="spinner" /> Enviando...</> : <>Enviar inscrição e pagar depois <Send size={18} /></>}
            </button>
            <button className="button button-orange" name="submitIntent" value="pay-now" type="submit" disabled={sending || !turnstileToken}>
              {sending ? <><LoaderCircle className="spinner" /> Abrindo...</> : <>Pagar agora <CircleDollarSign size={18} /></>}
            </button>
          </div>
        </div>
        </div>
      </form>
    </>
  );
}

