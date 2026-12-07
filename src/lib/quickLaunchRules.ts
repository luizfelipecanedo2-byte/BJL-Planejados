import {
  ACTIVE_CATEGORIES,
  FINANCIAL_INSTITUTIONS,
  PAYMENT_METHODS,
  SUBCATEGORIES,
  TransactionStatus,
  TransactionType,
} from "@/types/finance";

export interface QuickLaunchParsedTransaction {
  type: TransactionType;
  description: string;
  amount: number;
  category: string;
  subcategory: string;
  contact: string;
  financialInstitution: string;
  paymentMethod: string;
  competenceDate: string; // YYYY-MM-DD (Data da compra / lançamento)
  dueDate: string; // YYYY-MM-DD (Vencimento / Fatura)
  paymentDate: string | null; // YYYY-MM-DD ou null (Data de efetivação)
  status: TransactionStatus; // 'paid' | 'pending'
  installments: number; // 1 = à vista / parcela única
  orderService?: string;
  service?: string;
  appliedRuleNote?: string;
  source?: "gemini-edge" | "gemini-direct" | "local-smart";
}

export interface CardInvoiceRule {
  paymentMethod: string;
  dueDay: number;
  defaultInstitution: string;
  label: string;
}

export const CARD_INVOICE_RULES: Record<string, CardInvoiceRule> = {
  "Cartão Itaú": {
    paymentMethod: "Cartão Itaú",
    dueDay: 20,
    defaultInstitution: "Banco Itaú",
    label: "Fatura Cartão Itaú (dia 20)",
  },
  "Cartão Nubank": {
    paymentMethod: "Cartão Nubank",
    dueDay: 14,
    defaultInstitution: "Nubank",
    label: "Fatura Cartão Nubank (dia 14)",
  },
  "Cartão Mercado Pago": {
    paymentMethod: "Cartão Mercado Pago",
    dueDay: 4,
    defaultInstitution: "Mercado Pago",
    label: "Fatura Cartão Mercado Pago (dia 4)",
  },
};

/**
 * Formata uma Date como YYYY-MM-DD no fuso horário LOCAL do usuário (evita bug de UTC-3 após 21h).
 */
export function toLocalISODate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidISODate(str?: string | null): str is string {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function formatISODateToBR(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Calcula a próxima data de vencimento da fatura do cartão a partir da data da compra.
 * - Se o dia da compra for menor que dueDay -> dia dueDay do mês atual.
 * - Se o dia da compra for maior ou igual a dueDay -> dia dueDay do próximo mês.
 */
export function calculateNextCardDueDate(purchaseDateISO: string, dueDay: number): string {
  const baseStr = isValidISODate(purchaseDateISO) ? purchaseDateISO : toLocalISODate();
  const [year, month, day] = baseStr.split("-").map(Number); // month 1..12

  let targetYear = year;
  let targetMonth = month; // 1..12

  if (day >= dueDay) {
    targetMonth += 1;
    if (targetMonth > 12) {
      targetMonth = 1;
      targetYear += 1;
    }
  }

  const lastDayOfTargetMonth = new Date(targetYear, targetMonth, 0).getDate();
  const clampedDay = Math.min(dueDay, lastDayOfTargetMonth);

  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

/**
 * Desloca uma data ISO em +/- N meses preservando o dia (útil para trocar a fatura para mês seguinte/anterior).
 */
export function shiftISODateMonths(isoDate: string, deltaMonths: number, preferredDay?: number): string {
  const baseStr = isValidISODate(isoDate) ? isoDate : toLocalISODate();
  const [year, month, day] = baseStr.split("-").map(Number);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12; // 0..11
  const lastDay = new Date(targetYear, targetMonthIndex + 1, 0).getDate();
  const finalDay = Math.min(preferredDay || day, lastDay);

  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(finalDay).padStart(2, "0")}`;
}

function normalizeStr(s?: string | null): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function normalizePaymentMethod(rawMethod?: string | null, rawText = ""): string {
  const m = normalizeStr(rawMethod);
  const t = normalizeStr(rawText);
  const combined = `${m} ${t}`;

  // Se o campo veio exato e válido, prioriza
  const exact = PAYMENT_METHODS.find((pm) => normalizeStr(pm) === m);
  if (exact) return exact;

  const mentionsCard =
    m.includes("cartao") ||
    m.includes("credito") ||
    m.includes("fatura") ||
    /\bcart[aã]o\b|\bcarao\b|\bcredito\b|\bfatura\b/.test(t);

  if (m.includes("pix") || /\bpix\b/.test(t)) {
    // Só é Pix se não for explicitamente um cartão de crédito no campo extraído
    if (!m.includes("cartao") && !m.includes("credito")) return "Pix";
  }

  if (mentionsCard) {
    if (combined.includes("nubank") || combined.includes("roxinho") || combined.includes("nu bank")) {
      return "Cartão Nubank";
    }
    if (
      combined.includes("mercado pago") ||
      combined.includes("mercadopago") ||
      /\bcart[aã]o\s+(?:de\s+cr[eé]dito\s+)?(?:do\s+)?mp\b/.test(combined) ||
      /\bmp\b/.test(m)
    ) {
      return "Cartão Mercado Pago";
    }
    if (combined.includes("itau")) {
      return "Cartão Itaú";
    }
    if (combined.includes("c6")) {
      return "Cartão C6";
    }
    if (combined.includes("inter")) {
      return "Cartão Inter";
    }
    if (combined.includes("recarga")) {
      return "Cartão Recarga Pay";
    }
    // Se disse cartão mas não especificou o banco, padrão Cartão Itaú
    return "Cartão Itaú";
  }

  if (m.includes("boleto") || /\bboleto\b/.test(t)) return "Boleto";
  if (m.includes("dinheiro") || m.includes("especie") || /\bdinheiro\b|\bespecie\b/.test(t)) {
    return "Dinheiro";
  }

  // Última checagem por pix
  if (/\bpix\b/.test(combined)) return "Pix";

  return "Pix";
}

export function normalizeFinancialInstitution(
  rawInst?: string | null,
  paymentMethod?: string,
  rawText = ""
): string {
  const inst = normalizeStr(rawInst);
  const exact = FINANCIAL_INSTITUTIONS.find((fi) => normalizeStr(fi) === inst);
  if (exact) return exact;

  // Tenta extrair o que veio explicitamente depois de "instituicao ..." no texto original
  const t = normalizeStr(rawText);
  const instClauseMatch = t.match(/instituicao\s*(?:financeira)?\s*[:\-]?\s*([a-z0-9\s]{2,25})/);
  const searchSpace = inst || (instClauseMatch ? instClauseMatch[1] : "");

  if (searchSpace.includes("itau")) return "Banco Itaú";
  if (searchSpace.includes("nubank") || searchSpace.includes("nu bank")) return "Nubank";
  if (searchSpace.includes("mercado pago") || searchSpace.includes("mercadopago")) return "Mercado Pago";
  if (searchSpace.includes("recarga")) return "Recarga Pay";
  if (searchSpace.includes("dinheiro") || searchSpace.includes("caixa")) return "Dinheiro";

  // Inferir pela forma de pagamento
  if (paymentMethod === "Cartão Itaú") return "Banco Itaú";
  if (paymentMethod === "Cartão Nubank") return "Nubank";
  if (paymentMethod === "Cartão Mercado Pago") return "Mercado Pago";
  if (paymentMethod === "Cartão Recarga Pay") return "Recarga Pay";
  if (paymentMethod === "Dinheiro") return "Dinheiro";

  // Fallback pelo texto geral
  if (t.includes("nubank") || t.includes("nu bank")) return "Nubank";
  if (t.includes("mercado pago") || t.includes("mercadopago")) return "Mercado Pago";
  if (t.includes("recarga")) return "Recarga Pay";
  if (t.includes("dinheiro")) return "Dinheiro";
  if (t.includes("itau")) return "Banco Itaú";

  return "Banco Itaú";
}

export function inferCategoryAndSubcategory(
  type: TransactionType,
  description: string,
  contact: string,
  rawCategory?: string,
  rawSubcategory?: string
): { category: string; subcategory: string } {
  const validCategories = ACTIVE_CATEGORIES[type] || ACTIVE_CATEGORIES.expense;

  // Se já veio uma categoria oficial válida, valida a subcategoria correspondente
  if (rawCategory && validCategories.includes(rawCategory)) {
    const validSubs = SUBCATEGORIES[rawCategory] || [];
    if (rawSubcategory && validSubs.includes(rawSubcategory)) {
      return { category: rawCategory, subcategory: rawSubcategory };
    }
    // Tenta casar subcategoria aproximada dentro da categoria
    const normSub = normalizeStr(rawSubcategory);
    if (normSub) {
      const approx = validSubs.find((s) => normalizeStr(s).includes(normSub) || normSub.includes(normalizeStr(s)));
      if (approx) return { category: rawCategory, subcategory: approx };
    }
  }

  const hay = normalizeStr(`${description} ${contact} ${rawCategory || ""} ${rawSubcategory || ""}`);

  if (type === "income") {
    if (hay.includes("emprestimo") || hay.includes("pronampe") || hay.includes("financiamento")) {
      return { category: "Empréstimos e Financiamentos", subcategory: "Entrada de Empréstimo Bancário" };
    }
    if (hay.includes("rendimento") || hay.includes("juros")) {
      return { category: "Receitas Financeiras", subcategory: "Rendimento de Aplicação" };
    }
    const sub = hay.includes("entrada") || hay.includes("sinal")
      ? "Entrada"
      : hay.includes("restante") || hay.includes("final")
      ? "Restante"
      : hay.includes("parcela")
      ? "Parcela"
      : "Valor Total";
    return { category: "Receita com Serviço", subcategory: sub };
  }

  // Despesas específicas de marcenaria (BJL Planejados)
  if (/puxador|alca|perfil|acessorio|cabideiro|trilho|dobradic|amortecedor|pistao/.test(hay)) {
    if (/dobradic|corredic|pistao|trilho|ferrag|parafuso|cavilha|cantoneira|suporte/.test(hay) && !/puxador/.test(hay)) {
      return { category: "Custo com Materiais e Obras", subcategory: "Ferragens e Corrediças" };
    }
    return { category: "Custo com Materiais e Obras", subcategory: "Puxadores e Acessórios" };
  }
  if (/mdf|madeira|compensado|chapa|formica|laminado/.test(hay)) {
    return { category: "Custo com Materiais e Obras", subcategory: "Compra de MDF e Madeira" };
  }
  if (/fita de borda|fita borda|cola|silicone|thinner|solvente|adesivo|kleiberit/.test(hay)) {
    return { category: "Custo com Materiais e Obras", subcategory: "Fitas de Borda e Colas" };
  }
  if (/vidro|espelho|serralheria|aluminio|metalon|led|fita de led|fonte/.test(hay)) {
    return { category: "Custo com Materiais e Obras", subcategory: "Vidros, Espelhos e Serralheria" };
  }
  if (/frete|carreto|entrega|mudanca/.test(hay)) {
    return { category: "Custo com Materiais e Obras", subcategory: "Frete de Entrega da Obra" };
  }
  if (/ferrag|corredic|parafuso|prego|bucha|broca|lixa|disco|serra/.test(hay)) {
    if (/serra|lamina|fresa|disco/.test(hay)) {
      return { category: "Despesas com Maquinário e Veículos", subcategory: "Peças, Serras e Lâminas" };
    }
    return { category: "Custo com Materiais e Obras", subcategory: "Ferragens e Corrediças" };
  }
  if (/gasolina|etanol|diesel|combustivel|posto|abastec|oleo|pedagio|estacionamento/.test(hay)) {
    return { category: "Despesas com Maquinário e Veículos", subcategory: "Combustível e Lubrificantes" };
  }
  if (/pneu|mecanico|oficina|van|fiorino|caminhao|carro|manutencao.*veiculo/.test(hay)) {
    return { category: "Despesas com Maquinário e Veículos", subcategory: "Manutenção de Veículos / Van" };
  }
  if (/seccionadora|coladeira|compressor|tupia|furadeira|maquina/.test(hay)) {
    return { category: "Despesas com Maquinário e Veículos", subcategory: "Manutenção de Máquinas (Seccionadora, Coladeira etc.)" };
  }
  if (almocoOrSupermarketMatch(hay)) {
    return { category: "Despesas com Pessoal", subcategory: "Alimentação e Refeição" };
  }
  if (/salario|vale|adiantamento|folha|diaria/.test(hay)) {
    return { category: "Despesas com Pessoal", subcategory: "Salário Fixo da Equipe" };
  }
  if (/uniforme|epi|luva|oculos|mascara|botina/.test(hay)) {
    return { category: "Despesas com Pessoal", subcategory: "Uniformes e EPIs" };
  }
  if (/aluguel/.test(hay)) {
    return { category: "Despesas Operacionais", subcategory: "Aluguel da Oficina / Galpão / Loja" };
  }
  if (/energia|luz|enel|cpfl|cemig/.test(hay)) {
    return { category: "Despesas Operacionais", subcategory: "Energia Elétrica" };
  }
  if (/internet|vivo|claro|tim|telefone|celular/.test(hay)) {
    return { category: "Despesas Operacionais", subcategory: "Internet e Telefone" };
  }
  if (/limpeza|papelaria|escritorio|toner|impressora|saco de lixo|detergente/.test(hay)) {
    return { category: "Despesas Operacionais", subcategory: "Material de Escritório e Limpeza" };
  }
  if (/contador|contabilidade/.test(hay)) {
    return { category: "Despesas Operacionais", subcategory: "Contabilidade / Contador" };
  }
  if (/promob|software|sistema|assinatura|google|chatgpt|adobe/.test(hay)) {
    return { category: "Despesas Operacionais", subcategory: "Sistemas e Software (Promob/Corte)" };
  }
  if (/comissao|rt |arquiteto|trafego|anuncio|facebook|instagram|meta ads|google ads/.test(hay)) {
    if (/comissao/.test(hay)) return { category: "Despesas com Vendas", subcategory: "Comissão de Vendas" };
    if (/rt |arquiteto/.test(hay)) return { category: "Despesas com Vendas", subcategory: "RT Arquiteto / Reserva Técnica" };
    return { category: "Despesas com Vendas", subcategory: "Tráfego Pago / Anúncios" };
  }
  if (/simples nacional|das |imposto|iss|icms|darf/.test(hay)) {
    return { category: "Impostos sobre Vendas", subcategory: "Simples Nacional (DAS)" };
  }

  return {
    category: rawCategory && validCategories.includes(rawCategory) ? rawCategory : "Custo com Materiais e Obras",
    subcategory: "Outros Insumos da Obra",
  };
}

function almocoOrSupermarketMatch(hay: string): boolean {
  return /almoco|lanche|marmita|refeicao|cafe|agua mineral|padaria|restaurante|\bmercado(?!\s*(?:pago|livre))\b|supermercado|churrasco|comida/.test(
    hay
  );
}

/**
 * Aplica deterministicamente TODAS as regras de negócio de Lançamento Rápido da BJL:
 * 1. Cartão Itaú -> próxima fatura dia 20, sem data de efetivação (paymentDate = null), status = pending.
 * 2. Cartão Nubank -> próxima fatura dia 14, sem data de efetivação (paymentDate = null), status = pending.
 * 3. Cartão Mercado Pago -> próxima fatura dia 4, sem data de efetivação (paymentDate = null), status = pending.
 * 4. Outros cartões de crédito -> sem data de efetivação (paymentDate = null), status = pending.
 * 5. Pix -> se pago no pix (ou pix sem menção explícita a "a pagar/pendente"), data de efetivação = data do lançamento, status = paid.
 * 6. Dinheiro -> data de efetivação = data do lançamento, status = paid.
 * 7. Boleto -> pending e paymentDate = null, a menos que usuário diga explicitamente "pago/já paguei".
 */
export function applyQuickLaunchBusinessRules(
  draft: Partial<QuickLaunchParsedTransaction>,
  rawText = "",
  todayISO: string = toLocalISODate()
): QuickLaunchParsedTransaction {
  const normText = normalizeStr(rawText);
  const type: TransactionType = draft.type === "income" ? "income" : "expense";

  // Data da compra / lançamento (competência)
  let competenceDate = isValidISODate(draft.competenceDate) ? draft.competenceDate : todayISO;
  if (/\bhoje\b|\bdata de hoje\b/.test(normText)) {
    competenceDate = todayISO;
  } else if (/\bontem\b/.test(normText)) {
    const [y, m, d] = todayISO.split("-").map(Number);
    const yesterday = new Date(y, m - 1, d - 1, 12, 0, 0);
    competenceDate = toLocalISODate(yesterday);
  }

  const paymentMethod = normalizePaymentMethod(draft.paymentMethod, rawText);
  const financialInstitution = normalizeFinancialInstitution(
    draft.financialInstitution,
    paymentMethod,
    rawText
  );

  let dueDate = isValidISODate(draft.dueDate) ? draft.dueDate : competenceDate;
  let paymentDate: string | null = isValidISODate(draft.paymentDate) ? draft.paymentDate : null;
  let status: TransactionStatus = draft.status === "paid" ? "paid" : "pending";
  let appliedRuleNote = "";

  const isCreditCard = paymentMethod.startsWith("Cartão ");
  const cardRule = CARD_INVOICE_RULES[paymentMethod];

  const userSaidNextMonthInvoice =
    /proxima fatura do mes que vem|fatura do mes que vem|mes que vem|proximo mes/.test(normText);

  if (cardRule) {
    // Regra obrigatória: Cartão Itaú (dia 20), Cartão Nubank (dia 14) e Cartão Mercado Pago (dia 4) -> próxima fatura, sem data de efetivação, não pago
    let computedDue = calculateNextCardDueDate(competenceDate, cardRule.dueDay);
    if (userSaidNextMonthInvoice) {
      const [cY, cM] = competenceDate.split("-").map(Number);
      const [dY, dM] = computedDue.split("-").map(Number);
      // Se o cálculo padrão ficou no mesmo mês, empurra +1 mês porque o usuário pediu "mês que vem"
      if (cY === dY && cM === dM) {
        computedDue = shiftISODateMonths(computedDue, 1, cardRule.dueDay);
      }
    }
    dueDate = computedDue;
    paymentDate = null;
    status = "pending";
    appliedRuleNote = `${cardRule.label} • Vencimento ${formatISODateToBR(dueDate)} • Sem data de efetivação (Não pago)`;
  } else if (isCreditCard) {
    paymentDate = null;
    status = "pending";
    appliedRuleNote = `${paymentMethod} • Sem data de efetivação (Não pago)`;
  } else if (paymentMethod === "Pix") {
    const explicitlyUnpaid = /\bnao pago\b|\ba pagar\b|\bpendente\b|\bvai vencer\b|\bpagar dia\b/.test(normText);
    if (explicitlyUnpaid) {
      paymentDate = null;
      status = "pending";
      appliedRuleNote = "Pix agendado/pendente • Sem data de efetivação";
    } else {
      // Regra obrigatória: Pago no Pix -> data de efetivação igual à data do lançamento
      dueDate = competenceDate;
      paymentDate = competenceDate;
      status = "paid";
      appliedRuleNote = `Pago no Pix • Efetivação na mesma data do lançamento (${formatISODateToBR(competenceDate)})`;
    }
  } else if (paymentMethod === "Dinheiro") {
    const explicitlyUnpaid = /\bnao pago\b|\ba pagar\b|\bpendente\b/.test(normText);
    if (explicitlyUnpaid) {
      paymentDate = null;
      status = "pending";
    } else {
      dueDate = competenceDate;
      paymentDate = competenceDate;
      status = "paid";
      appliedRuleNote = `Pago em Dinheiro • Efetivação em ${formatISODateToBR(competenceDate)}`;
    }
  } else if (paymentMethod === "Boleto") {
    const explicitlyPaid = /\bja paguei\b|\bpago\b|\bquitado\b|\bpaguei o boleto\b/.test(normText) && !/\bnao pago\b/.test(normText);
    if (explicitlyPaid) {
      paymentDate = competenceDate;
      status = "paid";
      appliedRuleNote = `Boleto pago • Efetivação em ${formatISODateToBR(competenceDate)}`;
    } else {
      paymentDate = null;
      status = "pending";
      appliedRuleNote = `Boleto pendente • Vencimento em ${formatISODateToBR(dueDate)}`;
    }
  }

  const description = (draft.description || "").trim() || "Lançamento Rápido";
  const contact = (draft.contact || "").trim();
  const { category, subcategory } = inferCategoryAndSubcategory(
    type,
    description,
    contact,
    draft.category,
    draft.subcategory
  );

  const parsedAmount = Number(draft.amount);
  const amount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.round(parsedAmount * 100) / 100 : 0;

  const rawInstallments = Number(draft.installments);
  const installments = Number.isInteger(rawInstallments) && rawInstallments >= 2 && rawInstallments <= 48 ? rawInstallments : 1;

  return {
    type,
    description,
    amount,
    category,
    subcategory,
    contact,
    financialInstitution,
    paymentMethod,
    competenceDate,
    dueDate,
    paymentDate,
    status,
    installments,
    orderService: (draft.orderService || "").trim(),
    service: (draft.service || "").trim(),
    appliedRuleNote,
    source: draft.source,
  };
}

/**
 * Reaplica as regras de vencimento/efetivação quando o usuário troca manualmente a Forma de Pagamento
 * ou a Data da Compra no formulário de revisão do Lançamento Rápido.
 */
export function recalculateForPaymentMethodChange(
  current: QuickLaunchParsedTransaction,
  newPaymentMethod: string
): QuickLaunchParsedTransaction {
  const cardRule = CARD_INVOICE_RULES[newPaymentMethod];
  if (cardRule) {
    const nextDue = calculateNextCardDueDate(current.competenceDate, cardRule.dueDay);
    return {
      ...current,
      paymentMethod: newPaymentMethod,
      financialInstitution: cardRule.defaultInstitution,
      dueDate: nextDue,
      paymentDate: null,
      status: "pending",
      appliedRuleNote: `${cardRule.label} • Vencimento ${formatISODateToBR(nextDue)} • Sem data de efetivação (Não pago)`,
    };
  }

  if (newPaymentMethod.startsWith("Cartão ")) {
    const inst =
      newPaymentMethod === "Cartão Mercado Pago"
        ? "Mercado Pago"
        : newPaymentMethod === "Cartão Recarga Pay"
        ? "Recarga Pay"
        : current.financialInstitution || "Banco Itaú";
    return {
      ...current,
      paymentMethod: newPaymentMethod,
      financialInstitution: inst,
      paymentDate: null,
      status: "pending",
      appliedRuleNote: `${newPaymentMethod} • Sem data de efetivação (Não pago)`,
    };
  }

  if (newPaymentMethod === "Pix") {
    return {
      ...current,
      paymentMethod: "Pix",
      dueDate: current.competenceDate,
      paymentDate: current.competenceDate,
      status: "paid",
      appliedRuleNote: `Pago no Pix • Efetivação na mesma data do lançamento (${formatISODateToBR(current.competenceDate)})`,
    };
  }

  if (newPaymentMethod === "Dinheiro") {
    return {
      ...current,
      paymentMethod: "Dinheiro",
      financialInstitution: "Dinheiro",
      dueDate: current.competenceDate,
      paymentDate: current.competenceDate,
      status: "paid",
      appliedRuleNote: `Pago em Dinheiro • Efetivação em ${formatISODateToBR(current.competenceDate)}`,
    };
  }

  return {
    ...current,
    paymentMethod: newPaymentMethod,
    paymentDate: null,
    status: "pending",
    appliedRuleNote: `${newPaymentMethod} • Pendente (sem data de efetivação)`,
  };
}

function capitalizeFirst(str: string): string {
  const clean = str.trim();
  if (!clean) return "";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Parser local inteligente em Português (fallback instantâneo quando a API Gemini está offline ou sem chave).
 * Consegue interpretar frases naturais como:
 * "Comprei um puxador no Rossi , foi 20 reais , coprei no cartão de credito do Itau , Instituição Itau , foi na data de hoje"
 */
export function parseQuickTransactionLocal(
  rawText: string,
  todayISO: string = toLocalISODate()
): QuickLaunchParsedTransaction {
  const text = rawText.trim();
  const norm = normalizeStr(text);

  // 1. Tipo (Receita vs Despesa)
  const isIncome = /\b(recebi|entrou|recebimento|cliente pagou|venda de|faturei|entrada do cliente|pix recebido)\b/.test(norm);
  const type: TransactionType = isIncome ? "income" : "expense";

  // 2. Valor (R$ 1.250,50 | 20 reais | foi 20 | deu 45,90 | valor 120)
  let amount = 0;
  const amountPatterns = [
    /r\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i,
    /(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)\s*(?:reais|real|r\$)/i,
    /(?:foi|deu|custou|valor(?:\s*de)?|por|pagou|paguei|gastei|recebi)\s*(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i,
  ];
  for (const regex of amountPatterns) {
    const match = text.match(regex);
    if (match?.[1]) {
      const normalizedNum = match[1].includes(",")
        ? match[1].replace(/\./g, "").replace(",", ".")
        : match[1];
      const val = parseFloat(normalizedNum);
      if (!isNaN(val) && val > 0) {
        amount = val;
        break;
      }
    }
  }

  // 3. Parcelas (ex: em 3x, 3 parcelas, 2 vezes)
  let installments = 1;
  const instMatch = norm.match(/\b(?:em\s*)?(\d{1,2})\s*(?:x|vezes|parcelas?)\b/);
  if (instMatch?.[1]) {
    const n = parseInt(instMatch[1], 10);
    if (n >= 2 && n <= 48) installments = n;
  }

  // 4. Data da compra (hoje, ontem, DD/MM/YYYY, DD/MM, dia DD)
  let competenceDate = todayISO;
  const [todayY, todayM] = todayISO.split("-").map(Number);

  const fullDateMatch = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (fullDateMatch) {
    const d = parseInt(fullDateMatch[1], 10);
    const m = parseInt(fullDateMatch[2], 10);
    let y = fullDateMatch[3] ? parseInt(fullDateMatch[3], 10) : todayY;
    if (y < 100) y += 2000;
    const candidate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (isValidISODate(candidate)) competenceDate = candidate;
  } else if (/\bontem\b/.test(norm)) {
    const [y, m, d] = todayISO.split("-").map(Number);
    competenceDate = toLocalISODate(new Date(y, m - 1, d - 1, 12, 0, 0));
  } else {
    const dayOnlyMatch = norm.match(/\bdia\s+(\d{1,2})\b/);
    // Evita confundir "dia 20" / "dia 14" de fatura com data da compra
    if (dayOnlyMatch && !/fatura|venc/.test(norm.slice(Math.max(0, (dayOnlyMatch.index || 0) - 20), (dayOnlyMatch.index || 0) + 15))) {
      const d = parseInt(dayOnlyMatch[1], 10);
      const candidate = `${todayY}-${String(todayM).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (isValidISODate(candidate)) competenceDate = candidate;
    }
  }

  // 5. OS vinculada (ex: OS-042, OS 42)
  let orderService = "";
  const osMatch = text.match(/\b(OS[-\s#]*\d+)\b/i);
  if (osMatch?.[1]) {
    orderService = osMatch[1].toUpperCase().replace(/[\s#]+/, "-");
  }

  // 6. Fornecedor / Local ("no Rossi", "na Leo Madeiras", "fornecedor X", "posto Ipiranga")
  let contact = "";
  const firstClause = text.split(/[,.;\n]/)[0] || text;
  const vendorPatterns = [
    /(?:fornecedor|loja|mercado(?!\s*(?:pago|livre))|posto|cliente)\s*[:\-]?\s*([A-Za-zÀ-ÿ0-9&\-\s]{2,35}?)(?=\s*(?:,|;|foi|deu|por|no\s+cart|na\s+data|pago|pix|dinheiro|r\$|\d+\s*reais|$))/i,
    /\b(?:no|na|do|da|em)\s+(?:loja\s+|mercado(?!\s*(?:pago|livre))\s+|posto\s+|casa\s+)?([A-ZÀ-Ý][A-Za-zÀ-ÿ0-9&\-]*(?:\s+(?:de|da|do|dos|das|[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9&\-]*)){0,3})/u,
    /\b(?:no|na)\s+([A-Za-zÀ-ÿ0-9&\-]{2,25}(?:\s+[A-Za-zÀ-ÿ0-9&\-]{2,20})?)(?=\s*(?:,|;|foi|deu|valor|r\$|\d|$))/i,
  ];
  const forbiddenVendorWords = new Set([
    "cartao", "carao", "credito", "debito", "pix", "dinheiro", "boleto",
    "itau", "nubank", "mercadopago", "pago", "mp", "data", "hoje", "ontem", "fatura", "instituicao", "banco",
  ]);
  const isValidVendorCandidate = (rawCandidate: string) => {
    const candidate = rawCandidate.trim().replace(/\s+$/, "");
    const candidateNorm = normalizeStr(candidate);
    if (candidate.length < 2) return false;
    if (candidateNorm.startsWith("mercado pago") || candidateNorm.startsWith("cartao ")) return false;
    if (forbiddenVendorWords.has(candidateNorm) || forbiddenVendorWords.has(candidateNorm.split(" ")[0])) return false;
    return true;
  };
  // Prioriza encontrar o fornecedor na primeira oração antes de buscar no restante da frase
  for (const sourceText of [firstClause, text]) {
    if (contact) break;
    for (const pattern of vendorPatterns) {
      const match = sourceText.match(pattern);
      if (match?.[1] && isValidVendorCandidate(match[1])) {
        contact = capitalizeFirst(match[1].trim().replace(/\s+$/, ""));
        break;
      }
    }
  }

  // 7. Descrição limpa (pega o que foi comprado)
  let description = "";
  const boughtMatch = firstClause.match(
    /(?:comprei|paguei|gastei|recebi|compra\s+de|pagamento\s+de|despesa\s+de)\s+(?:um|uma|uns|umas|o|a|os|as)?\s*(.+?)(?=\s+(?:no|na|em|por|foi|deu|r\$|\d+\s*reais)\b|$)/i
  );
  if (boughtMatch?.[1]) {
    description = capitalizeFirst(boughtMatch[1].trim());
  } else {
    // Limpa valores e trechos financeiros da primeira frase
    description = capitalizeFirst(
      firstClause
        .replace(/r\$\s*[\d.,]+/gi, "")
        .replace(/\d+(?:[.,]\d+)?\s*reais/gi, "")
        .replace(/^(comprei|paguei|gastei|recebi)\s+/i, "")
        .trim()
    );
  }

  if (description && contact && !normalizeStr(description).includes(normalizeStr(contact))) {
    description = `${description} - ${contact}`;
  } else if (!description) {
    description = contact ? `Compra em ${contact}` : "Lançamento Rápido";
  }

  const paymentMethod = normalizePaymentMethod(undefined, text);
  const financialInstitution = normalizeFinancialInstitution(undefined, paymentMethod, text);

  return applyQuickLaunchBusinessRules(
    {
      type,
      description,
      amount,
      contact,
      paymentMethod,
      financialInstitution,
      competenceDate,
      dueDate: competenceDate,
      installments,
      orderService,
      source: "local-smart",
    },
    text,
    todayISO
  );
}

/**
 * Detector leve em tempo real para iluminar o checklist da "Colinha" enquanto o usuário digita.
 */
export function detectQuickLaunchChecklist(rawText: string) {
  const norm = normalizeStr(rawText);
  const hasItem = norm.replace(/\d+/g, "").trim().length >= 5;
  const vendorMatches = Array.from(
    norm.matchAll(/\b(?:no|na|fornecedor|loja|mercado(?!\s*pago)|posto|cliente)\s+([a-z0-9]{2,}(?:\s+[a-z0-9]{2,})?)/g)
  );
  const hasVendor = vendorMatches.some((m) => {
    const target = (m[1] || "").trim();
    return !/^(cartao|carao|credito|debito|pix|dinheiro|boleto|data|itau|nubank|mercadopago|mercado\s+pago|mp|fatura|instituicao|banco)\b/.test(
      target
    );
  });
  const hasAmount =
    /(r\$\s*\d|\d+\s*(reais|real)|(?:foi|deu|valor|custou|por|paguei|gastei|recebi)\s*\d|\d+[.,]\d{2})/.test(norm);
  const hasPaymentMethod =
    /\b(pix|cartao|carao|credito|dinheiro|boleto|especie)\b/.test(norm);
  const hasInstitution =
    /\b(itau|nubank|mercado pago|mercadopago|recarga|dinheiro|instituicao)\b/.test(norm);
  const hasDate =
    /\b(hoje|ontem|amanha|dia\s+\d{1,2}|\d{1,2}\/\d{1,2})\b/.test(norm);
  const hasOS = /\b(os[-\s#]*\d+|obra|cliente)\b/.test(norm);

  return {
    hasItem,
    hasVendor,
    hasAmount,
    hasPaymentMethod,
    hasInstitution,
    hasDate,
    hasOS,
  };
}
