import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  Zap,
  CheckCircle2,
  Circle,
  CreditCard,
  QrCode,
  Calendar,
  Building2,
  Store,
  Tag,
  Loader2,
  RotateCcw,
  Plus,
  Send,
  Mic,
  MicOff,
  Copy,
  ChevronLeft,
  ChevronRight,
  Key,
  ClipboardList,
  AlertCircle,
  Check,
  Wand2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  ACTIVE_CATEGORIES,
  FINANCIAL_INSTITUTIONS,
  PAYMENT_METHODS,
  SUBCATEGORIES,
  TransactionStatus,
  TransactionType,
} from "@/types/finance";
import { parseQuickTransactionWithAI } from "@/services/geminiService";
import {
  CARD_INVOICE_RULES,
  calculateNextCardDueDate,
  detectQuickLaunchChecklist,
  formatISODateToBR,
  QuickLaunchParsedTransaction,
  recalculateForPaymentMethodChange,
  shiftISODateMonths,
  toLocalISODate,
} from "@/lib/quickLaunchRules";

interface QuickLaunchAIDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Modo global (montado no MainLayout): escuta evento `open-bjl-quick-launch` e atalho Ctrl+L */
  globalMode?: boolean;
  onSaved?: () => void;
}

interface SessionCreatedItem {
  id: string;
  description: string;
  amount: number;
  paymentMethod: string;
  dueDate: string;
  status: TransactionStatus;
  installments: number;
}

const EXAMPLE_TEMPLATES = [
  {
    id: "itau",
    tag: "Cartão Itaú (Dia 20)",
    badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/30",
    text: "Comprei um puxador no Rossi, foi 20 reais, comprei no cartão de crédito do Itaú, Instituição Itaú, foi na data de hoje",
  },
  {
    id: "nubank",
    tag: "Cartão Nubank (Dia 14)",
    badgeClass: "bg-purple-500/15 text-purple-300 border-purple-500/30",
    text: "Comprei parafusos e corrediças na Casa do Marceneiro, deu 85,50, no cartão Nubank, Instituição Nubank, hoje",
  },
  {
    id: "mercadopago",
    tag: "Cartão Mercado Pago (Dia 4)",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    text: "Comprei chapas de MDF e ferragens na Leo Madeiras, foi 450 reais, no cartão Mercado Pago, Instituição Mercado Pago, hoje",
  },
  {
    id: "pix",
    tag: "Pago no Pix (Efetivado)",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    text: "Comprei cola e fita de borda no Rossi, foi 64 reais, pago no pix, Instituição Itaú, hoje",
  },
];

const SKELETON_TEMPLATE =
  "Comprei [O QUE COMPROU] no [FORNECEDOR], foi [VALOR] reais, no [CARTÃO ITAÚ / CARTÃO NUBANK / CARTÃO MERCADO PAGO / PAGO NO PIX], Instituição [ITAÚ / NUBANK / MERCADO PAGO], hoje";

const formatBRL = (val: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val || 0);

export const QuickLaunchAIDialog: React.FC<QuickLaunchAIDialogProps> = ({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  globalMode = false,
  onSaved,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setIsOpen = (val: boolean) => {
    if (controlledOnOpenChange) controlledOnOpenChange(val);
    else setInternalOpen(val);
  };

  const [rawText, setRawText] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [draft, setDraft] = useState<QuickLaunchParsedTransaction | null>(null);
  const [sessionHistory, setSessionHistory] = useState<SessionCreatedItem[]>([]);
  const [serviceOrders, setServiceOrders] = useState<
    Array<{ ticketNumber: string; client: string; action?: string }>
  >([]);
  const [isListening, setIsListening] = useState(false);
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [mobilePane, setMobilePane] = useState<"launch" | "guide">("launch");
  const [apiKeyInput, setApiKeyInput] = useState(
    () => localStorage.getItem("bjl_gemini_api_key") || ""
  );

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);

  // Escuta evento global `open-bjl-quick-launch` e atalho Ctrl+L (apenas no modo global)
  useEffect(() => {
    if (!globalMode) return;

    const handleOpenEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      setIsOpen(true);
      if (detail?.initialText) {
        setRawText(detail.initialText);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setIsOpen(true);
      }
    };

    window.addEventListener("open-bjl-quick-launch", handleOpenEvent);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("open-bjl-quick-launch", handleOpenEvent);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [globalMode]);

  // Carrega OS recentes para auto-vínculo opcional
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadOS = async () => {
      try {
        const { data } = await supabase
          .from("service_orders")
          .select("ticket_number, client, action")
          .order("created_at", { ascending: false })
          .limit(60);
        if (active && data) {
          setServiceOrders(
            data.map((o: any) => ({
              ticketNumber: o.ticket_number || "",
              client: o.client || "",
              action: o.action || "",
            }))
          );
        }
      } catch {
        // ignore
      }
    };
    loadOS();
    setTimeout(() => textareaRef.current?.focus(), 120);
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Para o microfone ao fechar
  useEffect(() => {
    if (!isOpen && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
    }
  }, [isOpen]);

  const checklist = useMemo(() => detectQuickLaunchChecklist(rawText), [rawText]);

  const checklistItems = useMemo(
    () => [
      {
        step: 1,
        title: "O que comprou",
        hint: "Ex: um puxador, parafusos, fita de borda, gasolina",
        done: checklist.hasItem,
        optional: false,
      },
      {
        step: 2,
        title: "Onde / Fornecedor",
        hint: "Ex: no Rossi, na Leo Madeiras, no Posto",
        done: checklist.hasVendor,
        optional: false,
      },
      {
        step: 3,
        title: "Valor gasto",
        hint: "Ex: foi 20 reais, R$ 45,90, deu 150",
        done: checklist.hasAmount,
        optional: false,
      },
      {
        step: 4,
        title: "Forma de pagamento",
        hint: "Ex: cartão Itaú, cartão Nubank, cartão Mercado Pago, Pix",
        done: checklist.hasPaymentMethod,
        optional: false,
      },
      {
        step: 5,
        title: "Instituição / Banco",
        hint: "Ex: Instituição Itaú, Nubank, Mercado Pago, Dinheiro",
        done: checklist.hasInstitution,
        optional: false,
      },
      {
        step: 6,
        title: "Data da compra",
        hint: "Ex: hoje, ontem, dia 10/12 (se omitir usa hoje)",
        done: checklist.hasDate,
        optional: false,
      },
      {
        step: 7,
        title: "OS / Cliente da obra",
        hint: "Ex: para OS-042 (opcional)",
        done: checklist.hasOS,
        optional: true,
      },
    ],
    [checklist]
  );

  const requiredDetectedCount = checklistItems.filter((i) => !i.optional && i.done).length;

  const speechSupported =
    typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  const toggleVoiceInput = () => {
    if (!speechSupported) {
      toast.error("Seu navegador não suporta ditado por voz. Digite normalmente no campo.");
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "pt-BR";
    recognition.continuous = false;
    recognition.interimResults = true;

    const baseText = rawText.trim();
    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => {
      setIsListening(false);
      toast.error("Não foi possível capturar o áudio. Verifique a permissão do microfone.");
    };
    recognition.onresult = (event: any) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      const next = baseText ? `${baseText} ${transcript.trim()}` : transcript.trim();
      setRawText(next);
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleInterpret = async (overrideText?: string) => {
    const textToParse = (overrideText ?? rawText).trim();
    if (!textToParse) {
      toast.error("Digite o que você comprou primeiro!");
      textareaRef.current?.focus();
      return;
    }

    setIsParsing(true);
    try {
      const parsed = await parseQuickTransactionWithAI({
        text: textToParse,
        customApiKey: apiKeyInput.trim() || undefined,
        serviceOrders,
      });
      setDraft(parsed);

      if (parsed.amount <= 0) {
        toast.warning("A IA não identificou o valor exato. Confira e preencha o Valor (R$) abaixo.");
      } else {
        toast.success(
          parsed.source === "local-smart"
            ? "Lançamento interpretado! Confira os campos antes de salvar."
            : "✨ IA interpretou seu lançamento! Confira e clique em Confirmar."
        );
      }
    } catch (err: any) {
      console.error("Erro ao interpretar lançamento rápido:", err);
      toast.error(err?.message || "Erro ao interpretar o texto.");
    } finally {
      setIsParsing(false);
    }
  };

  const handleUpdateDraft = <K extends keyof QuickLaunchParsedTransaction>(
    key: K,
    value: QuickLaunchParsedTransaction[K]
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;

      if (key === "paymentMethod") {
        return recalculateForPaymentMethodChange(prev, String(value));
      }

      if (key === "competenceDate") {
        const newCompDate = String(value);
        const cardRule = CARD_INVOICE_RULES[prev.paymentMethod];
        if (cardRule) {
          const nextDue = calculateNextCardDueDate(newCompDate, cardRule.dueDay);
          return {
            ...prev,
            competenceDate: newCompDate,
            dueDate: nextDue,
            paymentDate: null,
            status: "pending",
            appliedRuleNote: `${cardRule.label} • Vencimento ${formatISODateToBR(nextDue)} • Sem data de efetivação (Não pago)`,
          };
        }
        if (prev.paymentMethod === "Pix" && prev.status === "paid") {
          return {
            ...prev,
            competenceDate: newCompDate,
            dueDate: newCompDate,
            paymentDate: newCompDate,
            appliedRuleNote: `Pago no Pix • Efetivação na mesma data do lançamento (${formatISODateToBR(newCompDate)})`,
          };
        }
        return { ...prev, competenceDate: newCompDate };
      }

      if (key === "paymentDate") {
        const nextPaymentDate = value ? String(value) : null;
        return {
          ...prev,
          paymentDate: nextPaymentDate,
          status: nextPaymentDate ? "paid" : "pending",
        };
      }

      if (key === "status") {
        const nextStatus = value as TransactionStatus;
        return {
          ...prev,
          status: nextStatus,
          paymentDate: nextStatus === "paid" ? prev.paymentDate || prev.competenceDate : null,
        };
      }

      if (key === "type") {
        const nextType = value as TransactionType;
        const defaultCat = ACTIVE_CATEGORIES[nextType][0] || "";
        const defaultSub = (SUBCATEGORIES[defaultCat] || [])[0] || "";
        return {
          ...prev,
          type: nextType,
          category: defaultCat,
          subcategory: defaultSub,
        };
      }

      if (key === "category") {
        const nextCat = String(value);
        const firstSub = (SUBCATEGORIES[nextCat] || [])[0] || "";
        return {
          ...prev,
          category: nextCat,
          subcategory: firstSub,
        };
      }

      return { ...prev, [key]: value };
    });
  };

  const handleShiftDueMonth = (delta: number) => {
    if (!draft) return;
    const cardRule = CARD_INVOICE_RULES[draft.paymentMethod];
    const nextDue = shiftISODateMonths(draft.dueDate, delta, cardRule?.dueDay);
    setDraft({
      ...draft,
      dueDate: nextDue,
      appliedRuleNote: cardRule
        ? `${cardRule.label} • Vencimento ajustado para ${formatISODateToBR(nextDue)} • Sem data de efetivação (Não pago)`
        : draft.appliedRuleNote,
    });
  };

  const handleSaveTransaction = async (keepOpenForNext = false) => {
    if (!draft) return;
    if (!draft.description.trim()) {
      toast.error("Informe a descrição do lançamento.");
      return;
    }
    if (!draft.amount || draft.amount <= 0) {
      toast.error("Informe um valor maior que R$ 0,00.");
      return;
    }

    setIsSaving(true);
    try {
      const count = Math.max(1, Math.min(48, Number(draft.installments) || 1));
      const cardRule = CARD_INVOICE_RULES[draft.paymentMethod];
      const rowsToInsert = [];

      for (let i = 0; i < count; i++) {
        const installmentAmount =
          count > 1 ? Math.round((draft.amount / count) * 100) / 100 : draft.amount;
        const dueForRow =
          i === 0 ? draft.dueDate : shiftISODateMonths(draft.dueDate, i, cardRule?.dueDay);

        // Apenas a primeira parcela herda status 'paid' caso tenha data de efetivação; cartões sempre ficam pending
        const isFirstPaid = i === 0 && draft.status === "paid" && Boolean(draft.paymentDate);

        rowsToInsert.push({
          description: count > 1 ? `${draft.description.trim()} (${i + 1}/${count})` : draft.description.trim(),
          amount: installmentAmount,
          type: draft.type,
          category: draft.category || "Custo com Materiais e Obras",
          subcategory: draft.subcategory || "",
          service: draft.service || (draft.orderService ? draft.orderService : ""),
          contact: draft.contact.trim(),
          financial_institution: draft.financialInstitution || "Banco Itaú",
          payment_method: draft.paymentMethod || "Pix",
          competence_date: draft.competenceDate || toLocalISODate(),
          due_date: dueForRow,
          payment_date: isFirstPaid ? draft.paymentDate : null,
          status: isFirstPaid ? "paid" : "pending",
          invoice_number: "",
          order_service: draft.orderService || "",
          boleto_url: "",
        });
      }

      const { data: inserted, error } = await supabase
        .from("transactions")
        .insert(rowsToInsert)
        .select();

      if (error) throw error;

      // Notifica toda a aplicação (ex: página Financeiro) para recarregar na hora
      window.dispatchEvent(
        new CustomEvent("bjl-transaction-created", { detail: { inserted } })
      );
      if (onSaved) onSaved();

      const firstId = inserted?.[0]?.id || `tmp-${Date.now()}`;
      setSessionHistory((prev) => [
        {
          id: firstId,
          description: draft.description,
          amount: draft.amount,
          paymentMethod: draft.paymentMethod,
          dueDate: draft.dueDate,
          status: draft.status,
          installments: count,
        },
        ...prev,
      ]);

      const statusLabel =
        draft.status === "paid"
          ? `Pago em ${formatISODateToBR(draft.paymentDate)}`
          : `Pendente (Venc. ${formatISODateToBR(draft.dueDate)})`;

      toast.success(
        `✅ Lançado: ${draft.description} • ${formatBRL(draft.amount)} • ${statusLabel}`
      );

      setRawText("");
      setDraft(null);

      if (!keepOpenForNext) {
        setIsOpen(false);
      } else {
        setTimeout(() => textareaRef.current?.focus(), 80);
      }
    } catch (err: any) {
      console.error("Erro ao salvar lançamento rápido:", err);
      toast.error(err?.message || "Erro ao salvar lançamento no Financeiro.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveApiKey = () => {
    localStorage.setItem("bjl_gemini_api_key", apiKeyInput.trim());
    setShowKeyBox(false);
    toast.success("Chave Gemini salva! Agora o Lançamento Rápido usa a IA do Google Gemini.");
  };

  const currentCardRule = draft ? CARD_INVOICE_RULES[draft.paymentMethod] : undefined;
  const availableCategories = draft
    ? ACTIVE_CATEGORIES[draft.type] || ACTIVE_CATEGORIES.expense
    : ACTIVE_CATEGORIES.expense;
  const availableSubcategories = draft ? SUBCATEGORIES[draft.category] || [] : [];

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogContent className="w-[calc(100vw-0.75rem)] sm:w-[96vw] sm:max-w-5xl max-h-[94dvh] p-0 gap-0 overflow-hidden bg-[#0a0e17] border border-amber-500/30 shadow-[0_25px_80px_rgba(0,0,0,0.85)] flex flex-col rounded-2xl">
        {/* Cabeçalho */}
        <DialogHeader className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/10 bg-gradient-to-r from-amber-500/15 via-[#0f1626] to-[#0a0e17] shrink-0 text-left">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-7">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-black flex items-center justify-center shadow-[0_0_24px_rgba(245,158,11,0.4)] shrink-0">
                <Zap className="h-5 w-5 fill-black" />
              </div>
              <div>
                <DialogTitle className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-2">
                  Lançamento Rápido com IA
                  <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    Dia a Dia
                  </span>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-400 mt-0.5">
                  Escreva ou dite o que você comprou — a IA preenche categoria, vencimento da fatura ou efetivação do Pix automaticamente.
                </DialogDescription>
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowKeyBox((v) => !v)}
              className={cn(
                "h-8 px-2.5 rounded-xl text-[10px] font-bold uppercase tracking-wider border",
                apiKeyInput
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              )}
              title="Configurar chave API do Gemini (opcional se a Edge Function já estiver ativa)"
            >
              <Key className="h-3.5 w-3.5 mr-1.5" />
              {apiKeyInput ? "Chave Gemini OK" : "Chave IA"}
            </Button>
          </div>

          {showKeyBox && (
            <div className="mt-3 p-3 rounded-xl bg-black/40 border border-amber-500/25 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <Input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Cole sua chave Gemini (AIzaSy...) caso não use a Edge Function"
                className="h-9 text-xs bg-white/5 border-white/10 flex-1"
              />
              <Button
                type="button"
                size="sm"
                onClick={handleSaveApiKey}
                className="h-9 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs rounded-xl"
              >
                Salvar Chave
              </Button>
            </div>
          )}
        </DialogHeader>

        {/* Abas Mobile (no Desktop ficam lado a lado!) */}
        <div className="lg:hidden grid grid-cols-2 gap-1.5 p-2 bg-[#070b13] border-b border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => setMobilePane("launch")}
            className={cn(
              "h-9 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all",
              mobilePane === "launch"
                ? "bg-amber-500 text-black shadow-md"
                : "bg-white/5 text-slate-300"
            )}
          >
            <Zap className="h-3.5 w-3.5" />
            Lançar
          </button>
          <button
            type="button"
            onClick={() => setMobilePane("guide")}
            className={cn(
              "h-9 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all",
              mobilePane === "guide"
                ? "bg-amber-500 text-black shadow-md"
                : "bg-white/5 text-slate-300"
            )}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            Colinha ({requiredDetectedCount}/6)
          </button>
        </div>

        {/* Corpo em 2 colunas: Esquerda = Lançamento | Direita = Colinha */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-y-auto overscroll-contain">
          {/* COLUNA ESQUERDA: Input + Preview Editável */}
          <div className={cn(
            "lg:col-span-7 p-4 sm:p-5 space-y-4 sm:space-y-5 border-b lg:border-b-0 lg:border-r border-white/10",
            mobilePane === "guide" ? "hidden lg:block" : "block"
          )}>
            {/* Bloco 1: Digitação Natural */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="quick-launch-input"
                  className="text-xs font-black uppercase tracking-widest text-amber-400 flex items-center gap-1.5"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Descreva sua compra ou pagamento
                </Label>
                <span className="text-[10px] text-slate-400 hidden sm:inline">
                  Dica: aperte <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-slate-200">Ctrl + Enter</kbd> para interpretar
                </span>
              </div>

              <div className="relative">
                <Textarea
                  ref={textareaRef}
                  id="quick-launch-input"
                  rows={3}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      handleInterpret();
                    }
                  }}
                  placeholder='Ex: "Comprei um puxador no Rossi, foi 20 reais, comprei no cartão de crédito do Itaú, Instituição Itaú, foi na data de hoje"'
                  className="resize-none rounded-2xl bg-white/[0.04] border-white/15 focus-visible:ring-amber-500/50 text-sm text-white placeholder:text-slate-500 pr-12 py-3 leading-relaxed"
                />

                {speechSupported && (
                  <button
                    type="button"
                    onClick={toggleVoiceInput}
                    title={isListening ? "Parar ditado por voz" : "Ditar por voz (Microfone)"}
                    className={cn(
                      "absolute right-3 top-3 h-9 w-9 rounded-xl flex items-center justify-center transition-all border",
                      isListening
                        ? "bg-rose-500 text-white border-rose-400 animate-pulse shadow-lg shadow-rose-500/30"
                        : "bg-white/5 text-slate-300 border-white/10 hover:bg-amber-500/20 hover:text-amber-300 hover:border-amber-500/40"
                    )}
                  >
                    {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Button
                  type="button"
                  onClick={() => handleInterpret()}
                  disabled={isParsing || !rawText.trim()}
                  className="flex-1 sm:flex-none h-10 px-5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black text-xs uppercase tracking-wider shadow-[0_0_20px_rgba(245,158,11,0.3)]"
                >
                  {isParsing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Interpretando...
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-4 w-4 mr-2" />
                      Interpretar com IA
                    </>
                  )}
                </Button>

                {rawText && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRawText("");
                      setDraft(null);
                      textareaRef.current?.focus();
                    }}
                    className="h-10 px-3 rounded-xl text-xs text-slate-400 hover:text-white hover:bg-white/5"
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    Limpar
                  </Button>
                )}
              </div>
            </div>

            {/* Bloco 2: Prévia Estruturada & Editável */}
            {draft ? (
              <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-b from-white/[0.04] to-white/[0.02] p-4 space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
                {/* Banner da Regra Aplicada */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border",
                        draft.paymentMethod === "Cartão Itaú"
                          ? "bg-orange-500/15 text-orange-300 border-orange-500/35"
                          : draft.paymentMethod === "Cartão Nubank"
                          ? "bg-purple-500/15 text-purple-300 border-purple-500/35"
                          : draft.paymentMethod === "Cartão Mercado Pago"
                          ? "bg-sky-500/15 text-sky-300 border-sky-500/35"
                          : draft.status === "paid"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                          : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                      )}
                    >
                      {draft.paymentMethod.startsWith("Cartão") ? (
                        <CreditCard className="h-3.5 w-3.5" />
                      ) : (
                        <QrCode className="h-3.5 w-3.5" />
                      )}
                      {draft.appliedRuleNote || "Pronto para conferir"}
                    </span>
                  </div>

                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/5 text-slate-400 border border-white/10">
                    {draft.source === "local-smart" ? "Motor Local Rápido" : "✨ Gemini IA"}
                  </span>
                </div>

                {/* Linha 1: Descrição + Valor + Tipo */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6 space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Descrição
                    </Label>
                    <Input
                      value={draft.description}
                      onChange={(e) => handleUpdateDraft("description", e.target.value)}
                      className="h-9 rounded-xl bg-black/30 border-white/10 text-xs font-semibold text-white"
                    />
                  </div>
                  <div className="sm:col-span-3 space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Valor (R$)
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={draft.amount || ""}
                      onChange={(e) =>
                        handleUpdateDraft("amount", parseFloat(e.target.value) || 0)
                      }
                      className={cn(
                        "h-9 rounded-xl bg-black/30 border-white/10 text-sm font-black tabular-nums",
                        draft.amount <= 0
                          ? "border-rose-500/60 text-rose-300"
                          : draft.type === "income"
                          ? "text-emerald-400"
                          : "text-amber-300"
                      )}
                    />
                  </div>
                  <div className="sm:col-span-3 space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Tipo
                    </Label>
                    <Select
                      value={draft.type}
                      onValueChange={(v) => handleUpdateDraft("type", v as TransactionType)}
                    >
                      <SelectTrigger className="h-9 rounded-xl bg-black/30 border-white/10 text-xs font-bold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="expense">Despesa</SelectItem>
                        <SelectItem value="income">Receita</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Linha 2: Fornecedor + Forma + Instituição */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                      <Store className="h-3 w-3 text-amber-400" />
                      {draft.type === "income" ? "Cliente" : "Fornecedor / Loja"}
                    </Label>
                    <Input
                      value={draft.contact}
                      onChange={(e) => handleUpdateDraft("contact", e.target.value)}
                      placeholder="Ex: Rossi"
                      className="h-9 rounded-xl bg-black/30 border-white/10 text-xs text-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                      <CreditCard className="h-3 w-3 text-amber-400" />
                      Forma de Pagamento
                    </Label>
                    <Select
                      value={draft.paymentMethod}
                      onValueChange={(v) => handleUpdateDraft("paymentMethod", v)}
                    >
                      <SelectTrigger className="h-9 rounded-xl bg-black/30 border-white/10 text-xs font-semibold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAYMENT_METHODS.map((pm) => (
                          <SelectItem key={pm} value={pm}>
                            {pm}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                      <Building2 className="h-3 w-3 text-amber-400" />
                      Instituição Financeira
                    </Label>
                    <Select
                      value={draft.financialInstitution}
                      onValueChange={(v) => handleUpdateDraft("financialInstitution", v)}
                    >
                      <SelectTrigger className="h-9 rounded-xl bg-black/30 border-white/10 text-xs font-semibold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FINANCIAL_INSTITUTIONS.map((fi) => (
                          <SelectItem key={fi} value={fi}>
                            {fi}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Linha 3: Datas (Compra, Vencimento/Fatura, Efetivação) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-black/35 border border-white/10">
                  <div className="space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                      <Calendar className="h-3 w-3 text-slate-400" />
                      Data da Compra
                    </Label>
                    <Input
                      type="date"
                      value={draft.competenceDate}
                      onChange={(e) => handleUpdateDraft("competenceDate", e.target.value)}
                      className="h-9 rounded-xl bg-white/[0.04] border-white/10 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                        {currentCardRule ? `Fatura (Dia ${currentCardRule.dueDay})` : "Vencimento"}
                      </Label>
                      {draft.paymentMethod.startsWith("Cartão") && (
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleShiftDueMonth(-1)}
                            title="Mês anterior da fatura"
                            className="h-5 w-5 rounded bg-white/10 hover:bg-amber-500/30 text-slate-200 flex items-center justify-center"
                          >
                            <ChevronLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShiftDueMonth(1)}
                            title="Próxima fatura (+1 mês, se a atual já fechou)"
                            className="h-5 w-5 rounded bg-white/10 hover:bg-amber-500/30 text-slate-200 flex items-center justify-center"
                          >
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    <Input
                      type="date"
                      value={draft.dueDate}
                      onChange={(e) => handleUpdateDraft("dueDate", e.target.value)}
                      className="h-9 rounded-xl bg-white/[0.04] border-amber-500/40 text-xs font-bold text-amber-200"
                    />
                    {currentCardRule && (
                      <p className="text-[10px] text-slate-400">
                        Fatura fechou? Use <strong className="text-amber-300">&rsaquo;</strong> para +1 mês
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                        Data de Efetivação
                      </Label>
                      {draft.paymentDate ? (
                        <button
                          type="button"
                          onClick={() => handleUpdateDraft("paymentDate", null)}
                          className="text-[10px] font-bold text-rose-400 hover:underline"
                        >
                          Deixar em aberto
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleUpdateDraft("paymentDate", draft.competenceDate)}
                          className="text-[10px] font-bold text-emerald-400 hover:underline"
                        >
                          Marcar pago
                        </button>
                      )}
                    </div>
                    <Input
                      type="date"
                      value={draft.paymentDate || ""}
                      onChange={(e) =>
                        handleUpdateDraft("paymentDate", e.target.value ? e.target.value : null)
                      }
                      className={cn(
                        "h-9 rounded-xl bg-white/[0.04] text-xs",
                        draft.paymentDate
                          ? "border-emerald-500/50 text-emerald-300 font-bold"
                          : "border-white/10 text-slate-400"
                      )}
                    />
                    <p
                      className={cn(
                        "text-[10px] font-bold",
                        draft.status === "paid" ? "text-emerald-400" : "text-amber-400"
                      )}
                    >
                      {draft.status === "paid"
                        ? "● Status: Pago (Efetivado)"
                        : "○ Status: Não pago (Pendente)"}
                    </p>
                  </div>
                </div>

                {/* Linha 4: Categoria, Subcategoria, Parcelas e OS */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-5 space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                      <Tag className="h-3 w-3 text-amber-400" />
                      Categoria
                    </Label>
                    <Select
                      value={draft.category}
                      onValueChange={(v) => handleUpdateDraft("category", v)}
                    >
                      <SelectTrigger className="h-9 rounded-xl bg-black/30 border-white/10 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {availableCategories.map((cat) => (
                          <SelectItem key={cat} value={cat}>
                            {cat}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="sm:col-span-4 space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Subcategoria
                    </Label>
                    {availableSubcategories.length > 0 ? (
                      <Select
                        value={draft.subcategory}
                        onValueChange={(v) => handleUpdateDraft("subcategory", v)}
                      >
                        <SelectTrigger className="h-9 rounded-xl bg-black/30 border-white/10 text-xs">
                          <SelectValue placeholder="Selecione" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableSubcategories.map((sub) => (
                            <SelectItem key={sub} value={sub}>
                              {sub}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input
                        value={draft.subcategory}
                        onChange={(e) => handleUpdateDraft("subcategory", e.target.value)}
                        className="h-9 rounded-xl bg-black/30 border-white/10 text-xs"
                      />
                    )}
                  </div>

                  <div className="sm:col-span-3 space-y-1">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Parcelas
                    </Label>
                    <Input
                      type="number"
                      min={1}
                      max={48}
                      value={draft.installments}
                      onChange={(e) =>
                        handleUpdateDraft(
                          "installments",
                          Math.max(1, parseInt(e.target.value, 10) || 1)
                        )
                      }
                      className="h-9 rounded-xl bg-black/30 border-white/10 text-xs font-bold"
                    />
                  </div>
                </div>

                {/* Vínculo Opcional com OS */}
                <div className="space-y-1">
                  <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Vincular a Ordem de Serviço / Obra (Opcional)
                  </Label>
                  <Input
                    list="quick-launch-os-list"
                    value={draft.orderService || ""}
                    onChange={(e) => handleUpdateDraft("orderService", e.target.value)}
                    placeholder="Opcional: digite OS-042 ou nome do cliente..."
                    className="h-9 rounded-xl bg-black/30 border-white/10 text-xs"
                  />
                  <datalist id="quick-launch-os-list">
                    {serviceOrders.map((os, idx) => (
                      <option
                        key={`${os.ticketNumber}-${idx}`}
                        value={os.ticketNumber}
                      >
                        {os.ticketNumber} - {os.client}
                        {os.action ? ` (${os.action})` : ""}
                      </option>
                    ))}
                  </datalist>
                </div>

                {draft.installments > 1 && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>
                      Serão criados <strong>{draft.installments} lançamentos</strong> de{" "}
                      <strong>{formatBRL(draft.amount / draft.installments)}</strong> cada, com
                      vencimentos mensais a partir de{" "}
                      <strong>{formatISODateToBR(draft.dueDate)}</strong>.
                    </span>
                  </div>
                )}

                {/* Botões de Confirmação */}
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
                  <Button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleSaveTransaction(false)}
                    className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-600/25"
                  >
                    {isSaving ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4 mr-2" />
                    )}
                    Confirmar e Lançar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSaving}
                    onClick={() => handleSaveTransaction(true)}
                    className="h-11 px-4 rounded-xl border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 font-black text-xs uppercase tracking-wider"
                  >
                    <Plus className="h-4 w-4 mr-1.5" />
                    Lançar e Fazer Outro
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-5 text-center space-y-2">
                <div className="h-10 w-10 rounded-full bg-amber-500/10 border border-amber-500/25 flex items-center justify-center mx-auto text-amber-400">
                  <Send className="h-4 w-4" />
                </div>
                <p className="text-xs font-bold text-slate-200">
                  Digite a compra acima ou clique em um modelo da colinha ao lado
                </p>
                <p className="text-[11px] text-slate-400 max-w-md mx-auto leading-relaxed">
                  Assim que clicar em <strong className="text-amber-300">Interpretar com IA</strong>, o sistema preenche tudo automaticamente para você conferir antes de salvar no Financeiro.
                </p>
              </div>
            )}

            {/* Histórico rápido da sessão */}
            {sessionHistory.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
                  Lançados agora ({sessionHistory.length})
                </p>
                <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                  {sessionHistory.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span className="font-bold text-white truncate">
                          {item.description}
                          {item.installments > 1 ? ` (${item.installments}x)` : ""}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {item.paymentMethod} • {formatISODateToBR(item.dueDate)}
                        </span>
                      </div>
                      <span className="font-black text-emerald-300 tabular-nums shrink-0">
                        {formatBRL(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* COLUNA DIREITA: A "COLINHA" EM ORDEM */}
          <div className={cn(
            "lg:col-span-5 p-4 sm:p-5 bg-[#070b13] space-y-4",
            mobilePane === "launch" ? "hidden lg:block" : "block"
          )}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <ClipboardList className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-widest text-amber-300">
                    Colinha — Ordem Ideal
                  </h3>
                  <p className="text-[10px] text-slate-400">
                    Acende verde conforme você digita
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-amber-300 tabular-nums">
                {requiredDetectedCount}/6 ok
              </span>
            </div>

            {/* Passos numerados em ordem */}
            <div className="space-y-1.5">
              {checklistItems.map((item) => (
                <div
                  key={item.step}
                  className={cn(
                    "flex items-start gap-2.5 p-2 rounded-xl border transition-all duration-200",
                    item.done
                      ? "bg-emerald-500/10 border-emerald-500/30"
                      : "bg-white/[0.02] border-white/[0.06]"
                  )}
                >
                  <div
                    className={cn(
                      "h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 mt-0.5 transition-colors",
                      item.done
                        ? "bg-emerald-500 text-black"
                        : "bg-white/10 text-amber-300"
                    )}
                  >
                    {item.done ? <Check className="h-3 w-3 stroke-[3]" /> : item.step}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "text-xs font-bold",
                          item.done ? "text-emerald-300" : "text-white"
                        )}
                      >
                        {item.title}
                      </span>
                      {item.optional && (
                        <span className="text-[9px] uppercase font-bold text-slate-500">
                          Opcional
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 leading-snug mt-0.5">
                      {item.hint}
                    </p>
                  </div>
                  {item.done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-1" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-slate-600 shrink-0 mt-1" />
                  )}
                </div>
              ))}
            </div>

            {/* Quadro de Regras Automáticas */}
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                ⚡ Regras Automáticas Configuradas
              </p>
              <div className="space-y-1.5 text-[11px] leading-snug">
                <div className="flex items-start gap-2 text-slate-200">
                  <span className="h-2 w-2 rounded-full bg-orange-400 mt-1.5 shrink-0" />
                  <span>
                    <strong className="text-orange-300">Cartão Itaú:</strong> lança na próxima
                    fatura <strong className="text-white">dia 20</strong>, sem data de efetivação
                    (<span className="text-amber-300">Não pago</span>).
                  </span>
                </div>
                <div className="flex items-start gap-2 text-slate-200">
                  <span className="h-2 w-2 rounded-full bg-purple-400 mt-1.5 shrink-0" />
                  <span>
                    <strong className="text-purple-300">Cartão Nubank:</strong> lança na próxima
                    fatura <strong className="text-white">dia 14</strong>, sem data de efetivação
                    (<span className="text-amber-300">Não pago</span>).
                  </span>
                </div>
                <div className="flex items-start gap-2 text-slate-200">
                  <span className="h-2 w-2 rounded-full bg-sky-400 mt-1.5 shrink-0" />
                  <span>
                    <strong className="text-sky-300">Cartão Mercado Pago:</strong> lança na próxima
                    fatura <strong className="text-white">dia 4</strong>, sem data de efetivação
                    (<span className="text-amber-300">Não pago</span>).
                  </span>
                </div>
                <div className="flex items-start gap-2 text-slate-200">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 mt-1.5 shrink-0" />
                  <span>
                    <strong className="text-emerald-300">Pago no Pix:</strong> coloca a{" "}
                    <strong className="text-white">data de efetivação igual à do lançamento</strong>{" "}
                    (<span className="text-emerald-300">Pago</span>).
                  </span>
                </div>
              </div>
            </div>

            {/* Exemplos Clicáveis & Esqueleto */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Exemplos Prontos (clique para usar)
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setRawText(SKELETON_TEMPLATE);
                    setDraft(null);
                    setMobilePane("launch");
                    setTimeout(() => textareaRef.current?.focus(), 60);
                  }}
                  className="text-[10px] font-bold text-amber-400 hover:text-amber-300 flex items-center gap-1"
                >
                  <Copy className="h-3 w-3" />
                  Usar esqueleto
                </button>
              </div>

              <div className="space-y-1.5">
                {EXAMPLE_TEMPLATES.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => {
                      setRawText(ex.text);
                      setMobilePane("launch");
                      handleInterpret(ex.text);
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] hover:border-amber-500/40 transition-all group space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border",
                          ex.badgeClass
                        )}
                      >
                        {ex.tag}
                      </span>
                      <span className="text-[10px] font-bold text-amber-400 opacity-0 group-hover:opacity-100 transition-opacity">
                        Testar &rarr;
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                      "{ex.text}"
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default QuickLaunchAIDialog;
