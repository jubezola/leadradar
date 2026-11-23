"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Loader2, Mail, MessageCircle, Sparkles } from "lucide-react";
import { generateMessageAction, markContactedAction } from "@/app/actions";

type Channel = "whatsapp" | "email";
type Locale = "pt-PT" | "pt-BR";

export function MessageComposer({
  businessId,
  whatsapp,
  defaultLocale,
  aiEnabled,
  initial,
}: {
  businessId: number;
  whatsapp: string | null;
  defaultLocale: Locale;
  aiEnabled: boolean;
  initial?: { channel: Channel; locale: Locale; subject: string | null; content: string } | null;
}) {
  const [channel, setChannel] = useState<Channel>(initial?.channel ?? (whatsapp ? "whatsapp" : "email"));
  const [locale, setLocale] = useState<Locale>(initial?.locale ?? defaultLocale);
  const [subject, setSubject] = useState(initial?.subject ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [generating, startGenerate] = useTransition();
  const [sending, startSend] = useTransition();

  const generate = () =>
    startGenerate(async () => {
      setNotice(null);
      const res = await generateMessageAction({ businessId, channel, locale });
      if ("error" in res && res.error) return setNotice({ tone: "warn", text: res.error });
      if ("content" in res) {
        setContent(res.content ?? "");
        setSubject(res.subject ?? "");
        if (res.warning) setNotice({ tone: "warn", text: res.warning });
        else if (!res.ai) setNotice({ tone: "warn", text: "Sem chave da IA configurada: foi usado o modelo de mensagem padrão." });
      }
    });

  const registerContact = (after: (res: { ok?: boolean; sentToday?: number; limit?: number }) => void, onFail?: () => void) =>
    startSend(async () => {
      const full = channel === "email" && subject ? `Assunto: ${subject}

${content}` : content;
      const res = await markContactedAction({ businessId, channel, content: full });
      if (res && "error" in res && res.error) {
        onFail?.();
        return setNotice({ tone: "warn", text: res.error });
      }
      const sent = res && "sentToday" in res && channel === "whatsapp" ? ` Hoje: ${res.sentToday}/${res.limit} por WhatsApp.` : "";
      setNotice({ tone: "ok", text: `Contacto registado no funil (fase Contactado).${sent}` });
      after(res as { ok?: boolean });
    });

  // Abre uma janela em branco dentro do clique (para o navegador não a bloquear), verifica o limite diário
  // no servidor e só então abre o WhatsApp; se o limite foi atingido, fecha a janela.
  const openWhatsApp = () => {
    const win = window.open("", "_blank");
    if (win) win.opener = null;
    registerContact(
      () => {
        const url = `https://wa.me/${whatsapp}?text=${encodeURIComponent(content)}`;
        if (win) win.location.href = url;
        else window.open(url, "_blank", "noopener");
      },
      () => win?.close(),
    );
  };

  const openEmail = () => {
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(content)}`;
    registerContact(() => {});
  };

  const copy = async () => {
    const text = channel === "email" && subject ? `Assunto: ${subject}\n\n${content}` : content;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const seg = (on: boolean) =>
    `flex-1 rounded-lg px-3 py-1.5 text-sm transition ${on ? "bg-white font-medium text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800"}`;

  return (
    <section className="card p-5 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Sparkles className="h-4 w-4 text-signal-500" /> Mensagem de abordagem
        </h2>
        {!aiEnabled && <span className="text-xs text-ink-400">modelo padrão (sem IA)</span>}
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="flex rounded-xl bg-ink-100 p-1">
          <button type="button" className={seg(channel === "whatsapp")} onClick={() => setChannel("whatsapp")}>WhatsApp</button>
          <button type="button" className={seg(channel === "email")} onClick={() => setChannel("email")}>Email</button>
        </div>
        <div className="flex rounded-xl bg-ink-100 p-1">
          <button type="button" className={seg(locale === "pt-PT")} onClick={() => setLocale("pt-PT")}>Portugal</button>
          <button type="button" className={seg(locale === "pt-BR")} onClick={() => setLocale("pt-BR")}>Brasil</button>
        </div>
      </div>

      <button type="button" onClick={generate} disabled={generating} className="btn-primary mt-4 w-full">
        {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {content ? "Gerar outra versão" : "Gerar mensagem"}
      </button>

      {(content || generating) && (
        <div className="mt-4 space-y-3">
          {channel === "email" && (
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Assunto" className="input" aria-label="Assunto" />
          )}
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={channel === "email" ? 10 : 6}
            className="input resize-y leading-relaxed"
            aria-label="Mensagem"
            placeholder={generating ? "A escrever…" : ""}
          />
          <p className="text-right text-xs text-ink-400">{content.trim().split(/\s+/).filter(Boolean).length} palavras · pode editar antes de enviar</p>
          <div className="flex flex-wrap gap-2">
            {channel === "whatsapp" ? (
              <button type="button" onClick={openWhatsApp} disabled={!whatsapp || !content || sending} className="btn-signal flex-1">
                <MessageCircle className="h-4 w-4" /> {whatsapp ? "Abrir no WhatsApp" : "Sem número"}
              </button>
            ) : (
              <button type="button" onClick={openEmail} disabled={!content || sending} className="btn-signal flex-1">
                <Mail className="h-4 w-4" /> Abrir no email
              </button>
            )}
            <button type="button" onClick={copy} disabled={!content} className="btn-ghost">
              {copied ? <Check className="h-4 w-4 text-signal-600" /> : <Copy className="h-4 w-4" />} {copied ? "Copiado" : "Copiar"}
            </button>
            <button type="button" onClick={() => registerContact(() => {})} disabled={!content || sending} className="btn-ghost">
              Marcar como enviado
            </button>
          </div>
        </div>
      )}

      {notice && (
        <p className={`mt-3 rounded-xl px-3.5 py-2.5 text-sm ${notice.tone === "ok" ? "bg-signal-50 text-signal-700" : "bg-warm-50 text-warm-700"}`}>
          {notice.text}
        </p>
      )}
    </section>
  );
}
