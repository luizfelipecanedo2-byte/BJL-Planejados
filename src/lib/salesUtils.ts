import { Sale, SaleStatus } from "@/types/sale";

export function formatCurrency(value: number | undefined | null): string {
  if (value === null || value === undefined || isNaN(value) || !Number.isFinite(value)) {
    return "R$ 0,00";
  }
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

export function getLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return "-";
  const clean = String(dateStr).split("T")[0];
  const parts = clean.split("-");
  if (parts.length !== 3) return clean;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

export function getMetrics(sales: Sale[]) {
  const isWon = (status: SaleStatus) => status === "fechado" || status === "pos_venda";
  const isLost = (status: SaleStatus) => status === "nao_fechou" || status === "congelado";

  const totalRevenue = sales
    .filter((s) => isWon(s.status))
    .reduce((sum, s) => sum + s.totalValue, 0);

  const pipelineValue = sales
    .filter((s) => !isWon(s.status) && !isLost(s.status))
    .reduce((sum, s) => sum + s.totalValue, 0);

  const totalSales = sales.length;
  const closedSales = sales.filter((s) => isWon(s.status)).length;
  const lostSales = sales.filter((s) => isLost(s.status)).length;
  const conversionRate =
    totalSales > 0
      ? Math.round((closedSales / totalSales) * 100)
      : 0;


  const byStatus: Record<SaleStatus, number> = {
    prospecto: 0,
    contato: 0,
    visita: 0,
    projeto: 0,
    negociacao: 0,
    fechado: 0,
    nao_fechou: 0,
    congelado: 0,
    pos_venda: 0,
  };
  sales.forEach((s) => {
    byStatus[s.status]++;
  });

  return {
    totalRevenue,
    pipelineValue,
    totalSales,
    closedSales,
    lostSales,
    conversionRate,
    byStatus,
  };
}

export function calculateLeadScore(sale: Sale): number {
  if (!sale) return 0;
  if (sale.status === "fechado" || sale.status === "pos_venda") return 100;
  if (sale.status === "nao_fechou" || sale.status === "congelado") return 0;

  const stageWeights: Record<string, number> = {
    prospecto: 15,
    contato: 30,
    visita: 50,
    projeto: 70,
    negociacao: 85,
  };

  let score = stageWeights[sale.status] || 20;

  if (sale.temperature === "quente") score += 10;
  else if (sale.temperature === "frio") score -= 10;

  const channel = (sale.channel || "").toLowerCase();
  if (channel.includes("indicacao") || channel.includes("indicação") || channel.includes("arquitet")) {
    score += 5;
  }

  return Math.min(99, Math.max(5, score));
}
