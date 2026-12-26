import { useMemo, useEffect, useState } from "react";
import { Sale, STATUS_LABELS, SaleStatus } from "@/types/sale";
import { formatCurrency, getMetrics } from "@/lib/salesUtils";
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Users,
  CheckCircle,
  XCircle,
  BarChart3,
  Receipt,
  Target,
  CheckSquare,
  Circle,
  CheckCircle2,
  Clock,
  ArrowRight,
  Pencil,
  Check,
  X,
  Sparkles,
  ArrowUpRight,
  Activity
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PremiumCard } from "@/components/ui/PremiumCard";
import { toast } from "sonner";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  ReferenceLine,
  ComposedChart,
  Line,
} from "recharts";
import { CHANNEL_LABELS, SaleChannel } from "@/types/sale";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { Link } from "react-router-dom";
import { ExecutiveBIAnalytics } from "./ExecutiveBIAnalytics";
import { ExecutiveMorningBriefing } from "./ExecutiveMorningBriefing";
import { FelipeCommissionCard } from "./FelipeCommissionCard";
import { parseDateOnly } from "@/services/commissionService";
import {
  AnimatedHandsaw,
  SpinningSawBlade,
  AnimatedCabinet3D,
  AnimatedWoodPlane,
  AnimatedHammerAndChisel,
  AnimatedCordlessDrill,
  AnimatedTapeMeasure,
  AnimatedMdfPlanksAndClamps,
  WoodCuttingProgressBar,
  CarpentryWorkbenchScene,
  MarcenariaBadge,
} from "@/components/ui/WoodworkingArt";

interface Task {
  id: string;
  title: string;
  status: string;
  priority: string;
  project_name?: string;
  due_date?: string;
}

const MiniSparkline = ({
  color = "#f59e0b",
  trend = "up",
  values,
}: {
  color?: string;
  trend?: "up" | "down" | "neutral";
  values?: number[];
}) => {
  const { points, areaPoints } = useMemo(() => {
    if (values && values.length >= 2 && values.some((v) => v > 0)) {
      const maxVal = Math.max(...values, 1);
      const minVal = Math.min(...values, 0);
      const span = Math.max(maxVal - minVal, 1);
      const stepX = 120 / (values.length - 1);
      const coords = values.map((v, idx) => {
        const x = Math.round(idx * stepX * 10) / 10;
        const normalized = (v - minVal) / span;
        const y = Math.round((26 - normalized * 22) * 10) / 10;
        return `${x},${y}`;
      });
      const pts = coords.join(" ");
      return {
        points: pts,
        areaPoints: `${pts} 120,30 0,30`,
      };
    }

    const fallbackPoints =
      trend === "up"
        ? "0,25 15,22 30,24 45,18 60,20 75,12 90,14 105,6 120,4"
        : trend === "down"
        ? "0,6 15,8 30,14 45,12 60,18 75,16 90,22 105,20 120,26"
        : "0,16 15,14 30,18 45,15 60,16 75,14 90,17 105,15 120,16";

    return {
      points: fallbackPoints,
      areaPoints: `${fallbackPoints} 120,30 0,30`,
    };
  }, [values, trend]);

  const gradId = `spark-grad-${color.replace(/[^a-zA-Z0-9]/g, "")}`;

  return (
    <div className="w-full h-7 overflow-hidden mt-1 select-none pointer-events-none opacity-65 group-hover:opacity-100 transition-opacity duration-300">
      <svg viewBox="0 0 120 30" className="w-full h-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={color} stopOpacity="0.4" />
            <stop offset="100%" stopColor={color} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <polygon points={areaPoints} fill={`url(#${gradId})`} />
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={points}
        />
      </svg>
    </div>
  );
};

interface DashboardProps {
  sales: Sale[];
}

const Dashboard = ({ sales }: DashboardProps) => {
  const [viewType, setViewType] = useState<"monthly" | "q4" | "h2" | "yearly">("q4");
  const [selectedYear, setSelectedYear] = useState<string>(new Date().getFullYear().toString());
  const [recentTasks, setRecentTasks] = useState<Task[]>([]);
  const [totalPendingTasks, setTotalPendingTasks] = useState(0);
  const [userName, setUserName] = useState("Luiz Felipe");
  const [salesGoal, setSalesGoal] = useState(() => {
    return Number(localStorage.getItem('crm_sales_goal') || '150000');
  });
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState(salesGoal.toString());
  const [salesChartMode, setSalesChartMode] = useState<"area" | "bars">("area");
  const [salesSeriesFilter, setSalesSeriesFilter] = useState<"all" | "focus" | "closed">("focus");
  const [envChartMetric, setEnvChartMetric] = useState<"revenue" | "ticket" | "count">("revenue");

  const handleSaveGoal = () => {
    const newGoal = parseFloat(goalInput);
    if (!isNaN(newGoal) && newGoal > 0) {
      setSalesGoal(newGoal);
      localStorage.setItem('crm_sales_goal', newGoal.toString());
      setIsEditingGoal(false);
      toast.success(`Nova meta de vendas de ${formatCurrency(newGoal)} salva!`);
    } else {
      toast.error("Por favor, digite um valor válido.");
    }
  };

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          if (user.email === 'luizfelipe@bjl.com' || user.email === 'luizfelipe.canedo2@gmail.com') {
            setUserName("Luiz Felipe");
          } else {
            setUserName(user.email?.split('@')[0] || "Usuário");
          }
        }
      } catch (e) {
        console.error(e);
      }
    };
    fetchUser();
  }, []);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Bom dia";
    if (hour < 18) return "Boa tarde";
    return "Boa noite";
  }, []);

  useEffect(() => {
    const fetchTasks = async () => {
      const { data } = await supabase
        .from('tasks')
        .select('*')
        .eq('status', 'pending')
        .order('due_date', { ascending: true })
        .limit(3);
      
      const { count } = await supabase
        .from('tasks')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');
        
      setRecentTasks(data || []);
      setTotalPendingTasks(count || 0);
    };
    fetchTasks();
  }, []);

  const recentSales = useMemo(() => {
    return [...(sales || [])]
      .sort((a, b) => new Date(b.contactDate || b.createdAt || 0).getTime() - new Date(a.contactDate || a.createdAt || 0).getTime())
      .slice(0, 4);
  }, [sales]);

  const years = useMemo(() => {
    const yearsSet = new Set<string>();
    (sales || []).forEach(sale => {
      const isClosed = sale.status === "fechado" || sale.status === "pos_venda";
      const targetDate = isClosed 
        ? parseDateOnly(sale.closedDate) || parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt)
        : parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt);

      if (targetDate) {
        yearsSet.add(targetDate.getFullYear().toString());
      }
    });
    if (yearsSet.size === 0) yearsSet.add(new Date().getFullYear().toString());
    return Array.from(yearsSet).sort((a, b) => b.localeCompare(a));
  }, [sales]);

  const MONTH_NAMES = [
    "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
    "Jul", "Ago", "Set", "Out", "Nov", "Dez",
  ];

  const getFilteredSales = (year: string, monthIndex?: number, monthIndices?: number[]) => {
    return sales.filter((sale) => {
      const isClosed = sale.status === "fechado" || sale.status === "pos_venda";
      
      // Se a venda foi confirmada (fechada), ela pertence ao mês em que foi confirmada (closedDate)
      const targetDate = isClosed 
        ? parseDateOnly(sale.closedDate) || parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt)
        : parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt);

      if (!targetDate) return false;

      const yearMatch = targetDate.getFullYear().toString() === year;
      const monthMatch = monthIndices
        ? monthIndices.includes(targetDate.getMonth())
        : monthIndex !== undefined
        ? targetDate.getMonth() === monthIndex
        : true;

      return yearMatch && monthMatch;
    });
  };

  const getYearlyGraphData = (year: string, monthIndices?: number[]) => {
    const indices = monthIndices || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const bucketByMonth = new Map<number, {
      name: string;
      Fechado: number;
      "Em Andamento": number;
      Congelado: number;
      "Não Fechou": number;
      "Pós Venda": number;
    }>();

    indices.forEach((mIdx) => {
      bucketByMonth.set(mIdx, {
        name: MONTH_NAMES[mIdx],
        Fechado: 0,
        "Em Andamento": 0,
        Congelado: 0,
        "Não Fechou": 0,
        "Pós Venda": 0,
      });
    });

    const yearSales = getFilteredSales(year, undefined, indices);

    yearSales.forEach((sale) => {
      const isClosed = sale.status === "fechado" || sale.status === "pos_venda";
      const targetDate = isClosed 
        ? parseDateOnly(sale.closedDate) || parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt)
        : parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt);

      if (!targetDate) return;
      if (targetDate.getFullYear().toString() === year) {
        const monthIndex = targetDate.getMonth();
        const item = bucketByMonth.get(monthIndex);
        if (item) {
          // Unifica Fechado + Pós-Venda como vendas conquistadas no mês para não quebrar a curva ao entregar a obra
          if (isClosed) item.Fechado += sale.totalValue;
          else if (sale.status === "nao_fechou") item["Não Fechou"] += sale.totalValue;
          else if (sale.status === "congelado") item.Congelado += sale.totalValue;
          else item["Em Andamento"] += sale.totalValue;
        }
      }
    });

    return indices.map((mIdx) => bucketByMonth.get(mIdx)!);
  };

  const getDailyData = (monthSales: Sale[], year: number, month: number) => {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const data = Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      return {
        name: day.toString(),
        Fechado: 0,
        "Em Andamento": 0,
        Congelado: 0,
        "Não Fechou": 0,
        "Pós Venda": 0,
      };
    });

    monthSales.forEach((sale) => {
      const isClosed = sale.status === "fechado" || sale.status === "pos_venda";
      const targetDate = isClosed 
        ? parseDateOnly(sale.closedDate) || parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt)
        : parseDateOnly(sale.contactDate) || parseDateOnly(sale.createdAt);

      if (!targetDate) return;
      if (targetDate.getFullYear() === year && targetDate.getMonth() === month) {
        const day = targetDate.getDate();
        const item = data[day - 1];
        if (item) {
          if (isClosed) item.Fechado += sale.totalValue;
          else if (sale.status === "nao_fechou") item["Não Fechou"] += sale.totalValue;
          else if (sale.status === "congelado") item.Congelado += sale.totalValue;
          else item["Em Andamento"] += sale.totalValue;
        }
      }
    });

    return data;
  };

  const getChannelData = (salesToProcess: Sale[], closedOnly: boolean = false) => {
    const targetSales = closedOnly
      ? salesToProcess.filter(s => s.status === 'fechado' || s.status === 'pos_venda')
      : salesToProcess;
    const total = targetSales.length;
    if (total === 0) return [];

    const map = new Map<string, { count: number; revenue: number }>();
    targetSales.forEach(sale => {
      const channel = sale.channel || 'Outros';
      const curr = map.get(channel) || { count: 0, revenue: 0 };
      curr.count += 1;
      curr.revenue += Number(sale.totalValue || 0);
      map.set(channel, curr);
    });

    return Array.from(map.entries())
      .map(([name, info]) => ({
        name: CHANNEL_LABELS[name as SaleChannel] || name,
        value: info.count,
        revenue: info.revenue,
        percentage: ((info.count / total) * 100).toFixed(1)
      }))
      .sort((a, b) => b.revenue - a.revenue || b.value - a.value);
  };

  // Diagnóstico Executivo de Final de Ano (4º Trimestre vs 3º Trimestre e Melhores/Piores Meses do Ano)
  const yearEndDiagnostic = useMemo(() => {
    const yr = parseInt(selectedYear);
    const now = new Date();
    const isCurrentYear = yr === now.getFullYear();
    const lastElapsedMonth = isCurrentYear ? now.getMonth() : 11;

    const monthlyClosed = Array(12).fill(0);
    const monthlyBudgetsCount = Array(12).fill(0);
    const monthlyClosedCount = Array(12).fill(0);

    (sales || []).forEach((s) => {
      const isClosed = s.status === "fechado" || s.status === "pos_venda";
      const d = isClosed
        ? parseDateOnly(s.closedDate) || parseDateOnly(s.contactDate) || parseDateOnly(s.createdAt)
        : parseDateOnly(s.contactDate) || parseDateOnly(s.createdAt);
      if (!d || d.getFullYear() !== yr) return;
      const m = d.getMonth();
      monthlyBudgetsCount[m] += 1;
      if (isClosed) {
        monthlyClosed[m] += Number(s.totalValue || 0);
        monthlyClosedCount[m] += 1;
      }
    });

    const q4Revenue = monthlyClosed[9] + monthlyClosed[10] + monthlyClosed[11];
    const q3Revenue = monthlyClosed[6] + monthlyClosed[7] + monthlyClosed[8];
    const h2Revenue = q3Revenue + q4Revenue;
    const h1Revenue = monthlyClosed.slice(0, 6).reduce((a, b) => a + b, 0);
    const yearTotalRevenue = h1Revenue + h2Revenue;

    const q4Budgets = monthlyBudgetsCount[9] + monthlyBudgetsCount[10] + monthlyBudgetsCount[11];
    const q4Closed = monthlyClosedCount[9] + monthlyClosedCount[10] + monthlyClosedCount[11];
    const q4Conversion = q4Budgets > 0 ? Math.round((q4Closed / q4Budgets) * 100) : 0;

    const q4VsQ3Pct = q3Revenue > 0
      ? Math.round(((q4Revenue - q3Revenue) / q3Revenue) * 1000) / 10
      : q4Revenue > 0 ? 100 : 0;

    const janSepMonths = Math.max(1, Math.min(9, lastElapsedMonth + 1));
    const janSepAvg = monthlyClosed.slice(0, 9).reduce((a, b) => a + b, 0) / janSepMonths;
    const q4ElapsedMonths = isCurrentYear ? Math.max(1, Math.min(3, now.getMonth() - 8)) : 3;
    const q4MonthlyAvg = q4Revenue / Math.max(1, q4ElapsedMonths);
    const q4AvgVsRestPct = janSepAvg > 0
      ? Math.round(((q4MonthlyAvg - janSepAvg) / janSepAvg) * 1000) / 10
      : 0;

    let bestMonthIdx = -1;
    let bestMonthVal = -1;
    let weakestMonthIdx = -1;
    let weakestMonthVal = Number.POSITIVE_INFINITY;

    for (let m = 0; m <= lastElapsedMonth; m++) {
      const val = monthlyClosed[m];
      const hadActivity = monthlyBudgetsCount[m] > 0 || val > 0;
      if (val > bestMonthVal && val > 0) {
        bestMonthVal = val;
        bestMonthIdx = m;
      }
      if (hadActivity && val < weakestMonthVal) {
        weakestMonthVal = val;
        weakestMonthIdx = m;
      }
    }

    // Pipeline quente que vira para o próximo mês / próximo ano
    const carryOverDeals = (sales || []).filter(
      (s) => !["fechado", "pos_venda", "nao_fechou", "congelado"].includes(s.status)
    );
    const carryOverValue = carryOverDeals.reduce((acc, s) => acc + Number(s.totalValue || 0), 0);
    const hotCarryOverValue = carryOverDeals
      .filter((s) => s.status === "negociacao" || s.status === "projeto" || s.temperature === "quente")
      .reduce((acc, s) => acc + Number(s.totalValue || 0), 0);

    const q4Goal = salesGoal * 3;
    const q4GoalPct = q4Goal > 0 ? Math.round((q4Revenue / q4Goal) * 100) : 0;

    let verdictLevel: "excellent" | "good" | "warning" = "good";
    let verdictTitle = "Fim de Ano Estável & Saudável";
    let verdictSummary = "";

    if (q4Revenue >= q4Goal || (q4VsQ3Pct >= 15 && q4Revenue > 0)) {
      verdictLevel = "excellent";
      verdictTitle = "Reta Final Forte (Crescimento Comercial)";
      verdictSummary = q3Revenue > 0
        ? `O 4º trimestre acelerou +${q4VsQ3Pct}% frente ao 3º tri (${formatCurrency(q4Revenue)} vs ${formatCurrency(q3Revenue)}), com média mensal de ${formatCurrency(q4MonthlyAvg)}.`
        : `O 4º trimestre somou ${formatCurrency(q4Revenue)} em contratos fechados (${q4Closed} projetos).`;
    } else if (q4Revenue > 0 && q4VsQ3Pct >= -10) {
      verdictLevel = "good";
      verdictTitle = "Reta Final Equilibrada";
      verdictSummary = `O 4º trimestre manteve ritmo próximo ao trimestre anterior (${q4VsQ3Pct >= 0 ? "+" : ""}${q4VsQ3Pct}% vs 3º tri), acumulando ${formatCurrency(q4Revenue)} fechados e ${formatCurrency(hotCarryOverValue)} engatilhados para fechar.`;
    } else {
      verdictLevel = "warning";
      verdictTitle = "Atenção: Desaceleração na Reta Final";
      verdictSummary = q3Revenue > 0
        ? `O volume fechado em Out–Dez (${formatCurrency(q4Revenue)}) recuou ${q4VsQ3Pct}% em relação a Jul–Set (${formatCurrency(q3Revenue)}). Foque nas propostas em negociação (${formatCurrency(hotCarryOverValue)}) para virar o caixa.`
        : `Ainda há poucos fechamentos registrados em Out–Dez (${formatCurrency(q4Revenue)}). Revise se os contratos entregues têm data de fechamento preenchida.`;
    }

    return {
      q4Revenue,
      q3Revenue,
      h2Revenue,
      h1Revenue,
      yearTotalRevenue,
      q4Closed,
      q4Budgets,
      q4Conversion,
      q4VsQ3Pct,
      q4MonthlyAvg,
      janSepAvg,
      q4AvgVsRestPct,
      q4Goal,
      q4GoalPct,
      bestMonthName: bestMonthIdx >= 0 ? MONTH_NAMES[bestMonthIdx] : "-",
      bestMonthVal: bestMonthIdx >= 0 ? bestMonthVal : 0,
      weakestMonthName: weakestMonthIdx >= 0 ? MONTH_NAMES[weakestMonthIdx] : "-",
      weakestMonthVal: weakestMonthIdx >= 0 && weakestMonthVal !== Number.POSITIVE_INFINITY ? weakestMonthVal : 0,
      carryOverCount: carryOverDeals.length,
      carryOverValue,
      hotCarryOverValue,
      verdictLevel,
      verdictTitle,
      verdictSummary,
    };
  }, [sales, selectedYear, salesGoal]);

  const COLORS = ['#FFD700', '#F59E0B', '#D4AF37', '#B8860B', '#FCD34D'];

  const renderDashboardContent = (
    filteredSales: Sale[],
    titleSuffix: string,
    chartData: any[],
    isDaily: boolean = false,
    targetYear: string,
    targetMonth?: number,
    periodMonthsCount: number = 1,
    targetMonthIndices?: number[]
  ) => {
    const budgetSales = filteredSales;

    const revenueSales = filteredSales.filter(s => {
      if (s.status !== 'fechado' && s.status !== 'pos_venda') return false;
      const d = parseDateOnly(s.closedDate) || parseDateOnly(s.contactDate) || parseDateOnly(s.createdAt);
      if (!d) return false;
      const monthMatches = targetMonthIndices
        ? targetMonthIndices.includes(d.getMonth())
        : targetMonth === undefined || d.getMonth() === targetMonth;
      return d.getFullYear().toString() === targetYear && monthMatches;
    });

    const totalRevenue = revenueSales.reduce((sum, s) => sum + (s.totalValue || 0), 0);
    const totalBudget = budgetSales.reduce((sum, s) => sum + (s.totalValue || 0), 0);

    const pipelineValue = budgetSales
      .filter(s => !['fechado', 'nao_fechou', 'pos_venda', 'congelado'].includes(s.status))
      .reduce((sum, s) => sum + (s.totalValue || 0), 0);

    const lostSalesValue = budgetSales
      .filter(s => ['nao_fechou', 'congelado'].includes(s.status))
      .reduce((sum, s) => sum + (s.totalValue || 0), 0);

    const numBudgets = budgetSales.length;
    const numClosed = revenueSales.length; // Inclui Fechado + Pós-Venda para não derrubar conversão nem distorcer ticket médio
    const numLost = budgetSales.filter(s => s.status === 'nao_fechou' || s.status === 'congelado').length;

    const conversionRate = numBudgets > 0 ? Math.round((numClosed / numBudgets) * 100) : 0;
    const avgTicketClosed = numClosed > 0 ? totalRevenue / numClosed : 0;

    const channelData = getChannelData(revenueSales, true);
    const allChannelData = getChannelData(budgetSales, false);

    // Cálculo REAL de crescimento vs período equivalente anterior (Mês anterior, Trimestre anterior, Semestre anterior ou Ano anterior)
    const previousPeriodRevenue = (() => {
      const yr = parseInt(targetYear);
      if (targetMonthIndices && targetMonthIndices.length === 3) {
        // 4º Trimestre (Out-Dez) compara com 3º Trimestre (Jul-Set)
        return sales
          .filter((s) => {
            if (s.status !== "fechado" && s.status !== "pos_venda") return false;
            const d = parseDateOnly(s.closedDate) || parseDateOnly(s.contactDate) || parseDateOnly(s.createdAt);
            return !!d && d.getFullYear() === yr && [6, 7, 8].includes(d.getMonth());
          })
          .reduce((sum, s) => sum + (s.totalValue || 0), 0);
      }
      if (targetMonthIndices && targetMonthIndices.length === 6) {
        // 2º Semestre (Jul-Dez) compara com 1º Semestre (Jan-Jun)
        return sales
          .filter((s) => {
            if (s.status !== "fechado" && s.status !== "pos_venda") return false;
            const d = parseDateOnly(s.closedDate) || parseDateOnly(s.contactDate) || parseDateOnly(s.createdAt);
            return !!d && d.getFullYear() === yr && [0, 1, 2, 3, 4, 5].includes(d.getMonth());
          })
          .reduce((sum, s) => sum + (s.totalValue || 0), 0);
      }

      let prevYr = yr;
      let prevMo: number | undefined = undefined;
      if (targetMonth !== undefined) {
        if (targetMonth === 0) {
          prevYr = yr - 1;
          prevMo = 11;
        } else {
          prevMo = targetMonth - 1;
        }
      } else {
        prevYr = yr - 1;
      }
      return sales
        .filter((s) => {
          if (s.status !== "fechado" && s.status !== "pos_venda") return false;
          const d = parseDateOnly(s.closedDate) || parseDateOnly(s.contactDate) || parseDateOnly(s.createdAt);
          if (!d) return false;
          return d.getFullYear() === prevYr && (prevMo === undefined || d.getMonth() === prevMo);
        })
        .reduce((sum, s) => sum + (s.totalValue || 0), 0);
    })();

    const growthVsPreviousPct =
      previousPeriodRevenue > 0
        ? Math.round(((totalRevenue - previousPeriodRevenue) / previousPeriodRevenue) * 1000) / 10
        : totalRevenue > 0
        ? 100
        : 0;

    // Sparklines REAIS extraídos dos pontos do gráfico do período
    const closedSparkValues = chartData.map((d) => Number(d.Fechado || 0));
    const budgetSparkValues = chartData.map(
      (d) =>
        Number(d.Fechado || 0) +
        Number(d["Em Andamento"] || 0) +
        Number(d.Congelado || 0) +
        Number(d["Não Fechou"] || 0)
    );
    const lostSparkValues = chartData.map((d) => Number(d.Congelado || 0) + Number(d["Não Fechou"] || 0));

    // Classificação Moveleira por Ambiente Planejado (Cozinha, Closet, Quarto, Sala/Painel, Gourmet, Banheiro, Escritório)
    const environmentCategories = [
      { key: "cozinha", label: "Cozinha Planejada", icon: "🍳", woodTone: "#f59e0b", grain: "Freijó & Grafite", keywords: ["cozinha", "armario cozinha", "armário cozinha", "ilha", "despensa"] },
      { key: "closet", label: "Closet & Roupeiros", icon: "👔", woodTone: "#d97706", grain: "Nogueira & Linho", keywords: ["closet", "roupeiro", "guarda-roupa", "guarda roupa", "armario quarto"] },
      { key: "quarto", label: "Dormitório / Suíte", icon: "🛏️", woodTone: "#eab308", grain: "Carvalho & Branco", keywords: ["quarto", "dormit", "suíte", "suite", "cabeceira", "solteiro", "casal", "infantil"] },
      { key: "gourmet", label: "Área Gourmet & Bar", icon: "🥩", woodTone: "#ea580c", grain: "Imbuia & Preto", keywords: ["gourmet", "churrasqueira", "varanda", "adega", "bar"] },
      { key: "sala", label: "Sala & Painel Ripado", icon: "📺", woodTone: "#10b981", grain: "Cumaru Ripado", keywords: ["sala", "painel", "rack", "home", "tv", "ripado", "cristaleira"] },
      { key: "banheiro", label: "Banheiros & Lavanderia", icon: "🚿", woodTone: "#06b6d4", grain: "MDF Ultra Naval", keywords: ["banheiro", "lavabo", "gabinete", "lavanderia", "area de servico", "área de serviço"] },
      { key: "escritorio", label: "Escritório / Comercial", icon: "💼", woodTone: "#8b5cf6", grain: "Louro Freijó", keywords: ["escritorio", "escritório", "comercial", "loja", "consultorio", "consultório", "recepção", "mesa"] },
    ];

    const envMap = new Map<
      string,
      {
        key: string;
        name: string;
        icon: string;
        woodTone: string;
        grain: string;
        closedRevenue: number;
        pipelineRevenue: number;
        totalRevenue: number;
        totalCount: number;
        closedCount: number;
      }
    >();

    environmentCategories.forEach((cat) => {
      envMap.set(cat.key, {
        key: cat.key,
        name: cat.label,
        icon: cat.icon,
        woodTone: cat.woodTone,
        grain: cat.grain,
        closedRevenue: 0,
        pipelineRevenue: 0,
        totalRevenue: 0,
        totalCount: 0,
        closedCount: 0,
      });
    });

    budgetSales.forEach((s) => {
      const text = `${s.product || ""} ${s.projectName || ""} ${s.notes || ""}`.toLowerCase();
      const isClosed = s.status === "fechado" || s.status === "pos_venda";
      const isLost = s.status === "nao_fechou" || s.status === "congelado";
      const val = Number(s.totalValue || 0);

      let matchedKey = "";
      for (const cat of environmentCategories) {
        if (cat.keywords.some((kw) => text.includes(kw))) {
          matchedKey = cat.key;
          break;
        }
      }
      if (!matchedKey) {
        // Projeto completo ou múltiplos ambientes entram em Cozinha/Closet ou Dormitório proporcionalmente
        matchedKey = text.includes("completo") || text.includes("casa") || text.includes("apto") ? "cozinha" : "quarto";
      }

      const item = envMap.get(matchedKey);
      if (item) {
        item.totalCount += 1;
        item.totalRevenue += val;
        if (isClosed) {
          item.closedCount += 1;
          item.closedRevenue += val;
        } else if (!isLost) {
          item.pipelineRevenue += val;
        }
      }
    });

    const environmentWoodData = Array.from(envMap.values())
      .map((item) => {
        const activeOrClosedVal = item.closedRevenue > 0 ? item.closedRevenue : item.totalRevenue;
        const avgTicket = item.totalCount > 0 ? Math.round(item.totalRevenue / item.totalCount) : 0;
        const conversion = item.totalCount > 0 ? Math.round((item.closedCount / item.totalCount) * 100) : 0;
        return {
          ...item,
          displayRevenue: activeOrClosedVal,
          Fechado: item.closedRevenue,
          "Em Orçamento": item.pipelineRevenue,
          "Ticket Médio": avgTicket,
          "Projetos": item.totalCount,
          conversion,
        };
      })
      .filter((item) => item.totalCount > 0 || item.totalRevenue > 0)
      .sort((a, b) => b.totalRevenue - a.totalRevenue);

    const maxEnvRevenue = Math.max(...environmentWoodData.map((e) => e.totalRevenue), 1);
    const effectivePeriodGoal = salesGoal * periodMonthsCount;
    const goalPeriodLabel =
      periodMonthsCount === 12
        ? "Corte da Meta Anual (12m)"
        : periodMonthsCount === 6
        ? "Corte da Meta Semestral (6m)"
        : periodMonthsCount === 3
        ? "Corte da Meta 4º Tri (3m)"
        : "Corte da Meta Mensal";

    const chartTargetReference = isDaily
      ? Math.round(salesGoal / Math.max(chartData.length, 28))
      : salesGoal;

    const today = new Date();
    const yrNum = parseInt(targetYear);
    const firstMonthOfPeriod = targetMonth !== undefined ? targetMonth : (targetMonthIndices ? targetMonthIndices[0] : 0);
    const lastMonthOfPeriod = targetMonth !== undefined ? targetMonth : (targetMonthIndices ? targetMonthIndices[targetMonthIndices.length - 1] : 11);
    const periodStart = new Date(yrNum, firstMonthOfPeriod, 1, 0, 0, 0);
    const periodEnd = new Date(yrNum, lastMonthOfPeriod + 1, 0, 23, 59, 59);
    const isPeriodInProgress = today >= periodStart && today <= periodEnd;
    const totalDaysInPeriod = Math.max(1, Math.round((periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)));
    const elapsedDaysInPeriod = isPeriodInProgress
      ? Math.max(1, Math.ceil((today.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)))
      : totalDaysInPeriod;

    const projectedRevenue = isPeriodInProgress
      ? (totalRevenue / elapsedDaysInPeriod) * totalDaysInPeriod
      : totalRevenue;
    const projectedPercent = effectivePeriodGoal > 0 ? Math.round((projectedRevenue / effectivePeriodGoal) * 100) : 0;
    const progressPercent = effectivePeriodGoal > 0 ? (totalRevenue / effectivePeriodGoal) * 100 : 0;
    const progressBarWidth = Math.min(Math.max(progressPercent, 0), 100);

    return (
      <div className="space-y-8">
        {/* Centro de Comando Matinal */}
        <ExecutiveMorningBriefing />

        {/* Executive Cockpit Header & Monthly Target Module - Estilo Oficina & Marcenaria Viva */}
        <div className="executive-card p-6 sm:p-8 rounded-[2.5rem] border-metallic wood-ruler-top relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-primary/15 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
          
          <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-6 relative z-10">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <MarcenariaBadge label="Oficina & Cockpit de Marcenaria" variant="saw" />
                  <span className="text-[10px] font-mono text-amber-300/80 uppercase tracking-widest">
                    • BJL Planejados • {titleSuffix}
                  </span>
                </div>
                
                <h2 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight flex items-center gap-2.5">
                  {greeting}, <span className="shimmer-gold">{userName}</span>
                </h2>
                <p className="text-xs text-muted-foreground max-w-md leading-relaxed">
                  Painel artesanal e executivo da marcenaria. Acompanhe o corte de metas, contratos sob medida, linha de produção e faturamento em tempo real.
                </p>
              </div>

              {/* Ilustração Viva da Bancada de Marcenaria (Serrote cortando prancha + Serra Circular + Esquadro) */}
              <div className="hidden sm:flex shrink-0">
                <CarpentryWorkbenchScene />
              </div>
            </div>

            {/* Target Progress Module com Serrote Cortando a Tábua da Meta! */}
            <div className="w-full xl:w-[410px] bg-[#2b190d]/85 backdrop-blur-xl p-5 rounded-tl-3xl rounded-br-3xl rounded-tr-xl rounded-bl-xl border border-amber-500/35 space-y-3 shrink-0 shadow-2xl relative">
              <div className="flex justify-between items-center text-xs">
                <div className="flex items-center gap-2">
                  <SpinningSawBlade size="sm" className="w-4 h-4" />
                  <span className="font-bold text-amber-100 uppercase tracking-wider text-[10px]">{goalPeriodLabel}</span>
                </div>
                {isEditingGoal ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      value={goalInput}
                      onChange={(e) => setGoalInput(e.target.value)}
                      placeholder="Meta/mês"
                      className="w-24 text-xs bg-black/80 border border-primary/40 text-white rounded-lg px-2 py-1 font-bold focus:outline-none focus:ring-1 focus:ring-primary"
                      autoFocus
                    />
                    <button onClick={handleSaveGoal} className="text-emerald-400 hover:text-emerald-300 p-1 bg-emerald-500/10 rounded-lg">
                      <Check size={14} />
                    </button>
                    <button onClick={() => { setIsEditingGoal(false); setGoalInput(salesGoal.toString()); }} className="text-rose-400 hover:text-rose-300 p-1 bg-rose-500/10 rounded-lg">
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="font-black text-sm text-primary font-mono">{progressPercent.toFixed(1)}%</span>
                    <button onClick={() => setIsEditingGoal(true)} className="text-[10px] text-muted-foreground hover:text-primary transition-colors p-1" title="Ajustar Meta Mensal Base">
                      <Pencil size={12} />
                    </button>
                  </div>
                )}
              </div>

              {/* Barra Tábua de Madeira com Serrote Animado Cortando */}
              <WoodCuttingProgressBar
                percent={progressBarWidth}
                showSaw={true}
                height="md"
                colorVariant="wood"
              />

              <div className="flex justify-between items-center text-[10px] font-mono tabular-nums">
                <span className="text-emerald-400 font-bold">{formatCurrency(totalRevenue)}</span>
                <span className="text-amber-200/70">Meta: {formatCurrency(effectivePeriodGoal)}</span>
              </div>

              <div className="pt-2 border-t border-amber-500/15 flex items-center justify-between text-[9px] font-mono text-muted-foreground">
                {isPeriodInProgress ? (
                  <>
                    <span className="flex items-center gap-1 text-primary/90">
                      <Sparkles className="h-3 w-3 text-amber-400" />
                      Ritmo Atual: {projectedPercent}% estimado
                    </span>
                    <span>Projeção: <strong className="text-white">{formatCurrency(projectedRevenue)}</strong></span>
                  </>
                ) : (
                  <>
                    <span className="flex items-center gap-1 text-amber-300/90">
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                      Período Consolidado
                    </span>
                    <span>Base mensal: <strong className="text-white">{formatCurrency(salesGoal)}/mês</strong></span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* PAINEL EXECUTIVO: BALANÇO DE RETA FINAL (4º TRIMESTRE OUT-DEZ & FECHAMENTO DO ANO) */}
        <div className={cn(
          "executive-card p-6 sm:p-7 rounded-[2.5rem] border-metallic relative overflow-hidden space-y-5",
          yearEndDiagnostic.verdictLevel === "excellent"
            ? "border-emerald-500/40"
            : yearEndDiagnostic.verdictLevel === "warning"
            ? "border-rose-500/40"
            : "border-amber-500/35"
        )}>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn(
                  "px-3 py-1 rounded-full text-[10px] font-mono font-black uppercase tracking-wider border",
                  yearEndDiagnostic.verdictLevel === "excellent"
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : yearEndDiagnostic.verdictLevel === "warning"
                    ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                    : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                )}>
                  {yearEndDiagnostic.verdictLevel === "excellent" ? "🚀 " : yearEndDiagnostic.verdictLevel === "warning" ? "⚠️ " : "⚖️ "}
                  {yearEndDiagnostic.verdictTitle}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
                  Balanço de Final de Ano • {selectedYear}
                </span>
              </div>
              <h3 className="text-lg sm:text-xl font-black text-white tracking-tight">
                Termômetro de Reta Final: Como foi o Fim de Ano ({selectedYear})?
              </h3>
              <p className="text-xs text-muted-foreground max-w-3xl leading-relaxed">
                {yearEndDiagnostic.verdictSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setViewType("q4")}
                className={cn(
                  "px-3.5 py-2 rounded-xl text-[10px] font-mono font-black uppercase tracking-wider transition-all border",
                  viewType === "q4"
                    ? "bg-amber-500 text-black border-amber-400 shadow-lg"
                    : "bg-white/5 text-amber-200 border-amber-500/30 hover:bg-amber-500/15"
                )}
              >
                🔥 Focar Out–Dez (4º Tri)
              </button>
              <button
                type="button"
                onClick={() => setViewType("yearly")}
                className={cn(
                  "px-3.5 py-2 rounded-xl text-[10px] font-mono font-black uppercase tracking-wider transition-all border",
                  viewType === "yearly"
                    ? "bg-primary text-primary-foreground border-primary shadow-lg"
                    : "bg-white/5 text-muted-foreground border-white/10 hover:text-white"
                )}
              >
                📊 Ver Ano Completo
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase text-amber-300">4º Trimestre (Out–Dez)</span>
                <span className={cn(
                  "text-[10px] font-mono font-black px-2 py-0.5 rounded-full",
                  yearEndDiagnostic.q4VsQ3Pct >= 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                )}>
                  {yearEndDiagnostic.q4VsQ3Pct >= 0 ? "+" : ""}{yearEndDiagnostic.q4VsQ3Pct}% vs 3º Tri
                </span>
              </div>
              <div className="text-xl sm:text-2xl font-black font-mono text-white">
                {formatCurrency(yearEndDiagnostic.q4Revenue)}
              </div>
              <p className="text-[10px] font-mono text-muted-foreground">
                {yearEndDiagnostic.q4Closed} fechados de {yearEndDiagnostic.q4Budgets} ({yearEndDiagnostic.q4Conversion}% conv. • {yearEndDiagnostic.q4GoalPct}% da meta 3m)
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-1">
              <span className="text-[10px] font-mono font-bold uppercase text-cyan-300 block">
                2º Semestre vs 1º Semestre
              </span>
              <div className="text-xl sm:text-2xl font-black font-mono text-white">
                {formatCurrency(yearEndDiagnostic.h2Revenue)}
              </div>
              <p className="text-[10px] font-mono text-muted-foreground">
                1º Sem: <strong className="text-white">{formatCurrency(yearEndDiagnostic.h1Revenue)}</strong> • Ano: <strong className="text-emerald-400">{formatCurrency(yearEndDiagnostic.yearTotalRevenue)}</strong>
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-black/30 border border-emerald-500/25 space-y-1">
              <span className="text-[10px] font-mono font-bold uppercase text-emerald-400 block">
                🏆 Melhor vs ⚠️ Mais Fraco ({selectedYear})
              </span>
              <div className="flex items-baseline justify-between gap-2 pt-0.5">
                <div>
                  <span className="text-xs font-black text-emerald-300 uppercase">{yearEndDiagnostic.bestMonthName}</span>
                  <span className="text-sm font-mono font-black text-white block">{formatCurrency(yearEndDiagnostic.bestMonthVal)}</span>
                </div>
                <div className="text-right">
                  <span className="text-xs font-black text-rose-300 uppercase">{yearEndDiagnostic.weakestMonthName}</span>
                  <span className="text-sm font-mono font-black text-rose-300/90 block">{formatCurrency(yearEndDiagnostic.weakestMonthVal)}</span>
                </div>
              </div>
              <p className="text-[10px] font-mono text-muted-foreground">
                Média Out–Dez: {formatCurrency(yearEndDiagnostic.q4MonthlyAvg)}/mês
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-primary/10 border border-primary/30 space-y-1">
              <span className="text-[10px] font-mono font-bold uppercase text-primary block">
                🎯 Engatilhado p/ Virada de Ano
              </span>
              <div className="text-xl sm:text-2xl font-black font-mono text-amber-300">
                {formatCurrency(yearEndDiagnostic.hotCarryOverValue)}
              </div>
              <p className="text-[10px] font-mono text-muted-foreground">
                Quentes/Negociação (de {formatCurrency(yearEndDiagnostic.carryOverValue)} em {yearEndDiagnostic.carryOverCount} propostas abertas)
              </p>
            </div>
          </div>
        </div>

        {/* Bento Grid 2.0 - Cada card com uma arte exclusiva de Marcenaria & Móveis Planejados */}
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {/* HERO CARD (Spans 2 columns on desktop) - Ilustração Móvel Planejado 3D */}
          <div className="md:col-span-2 lg:col-span-2 executive-card p-6 sm:p-7 rounded-3xl border-metallic wood-ruler-top flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none group-hover:scale-125 transition-transform duration-700" />
            <div className="absolute right-2 bottom-4 opacity-30 group-hover:opacity-55 transition-opacity pointer-events-none">
              <AnimatedCabinet3D size="xl" />
            </div>
            
            <div className="relative z-10 flex flex-col justify-between h-full space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-2xl bg-primary/15 border border-primary/30 text-primary">
                    <AnimatedCabinet3D size="sm" className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-amber-200/80">Receita Faturada & Móveis Contratados</h3>
                    <p className={cn(
                      "text-[10px] font-semibold flex items-center gap-1 mt-0.5 font-mono",
                      growthVsPreviousPct >= 0 ? "text-emerald-400" : "text-rose-400"
                    )}>
                      {growthVsPreviousPct >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                      {previousPeriodRevenue > 0
                        ? `${growthVsPreviousPct >= 0 ? "+" : ""}${growthVsPreviousPct}% vs período anterior (${formatCurrency(previousPeriodRevenue)})`
                        : totalRevenue > 0
                        ? "Faturamento ativo no período selecionado"
                        : "Aguardando fechamentos no período"}
                    </p>
                  </div>
                </div>

                <div className="px-3.5 py-1.5 rounded-full bg-primary/15 border border-primary/30 text-amber-200 font-mono text-[10px] font-bold shadow-inner">
                  {numClosed} {numClosed === 1 ? 'Projeto Fechado' : 'Projetos Fechados'}
                </div>
              </div>

              <div className="space-y-1.5 my-2">
                <div className="text-3xl sm:text-5xl font-black metric-value tracking-tight text-white font-mono">
                  <AnimatedCounter value={totalRevenue} formatter={formatCurrency} />
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-muted-foreground">
                  <span>Pipeline Ativo: <strong className="text-amber-300 font-mono">{formatCurrency(pipelineValue)}</strong></span>
                  <span>•</span>
                  <span>Conversão: <strong className="text-emerald-400 font-mono">{conversionRate}%</strong></span>
                </div>
              </div>

              <MiniSparkline color="#f59e0b" trend={growthVsPreviousPct >= 0 ? "up" : "down"} values={closedSparkValues} />
            </div>
          </div>

          {/* CARD DE COMISSÃO FELIPE (3% EM TEMPO REAL) */}
          <div className="md:col-span-2 lg:col-span-2">
            <FelipeCommissionCard
              totalRevenue={totalRevenue}
              revenueSales={revenueSales}
              targetYear={targetYear}
              targetMonth={targetMonth}
              titleSuffix={titleSuffix}
              allSales={sales}
            />
          </div>

          {/* SATELLITE 1: Valor Total Orçado - Ilustração Trena & Medição */}
          <div className="executive-card p-6 rounded-3xl border-metallic flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute -right-2 bottom-6 opacity-25 group-hover:opacity-50 transition-opacity pointer-events-none">
              <AnimatedTapeMeasure size="lg" />
            </div>
            <div className="flex items-center justify-between relative z-10">
              <div className="p-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
                <AnimatedTapeMeasure size="sm" className="w-7 h-6" />
              </div>
              <span className="text-[9px] font-bold font-mono px-2.5 py-1 rounded-full bg-amber-950/60 border border-amber-500/25 text-amber-200">
                {numBudgets} medições/propostas
              </span>
            </div>

            <div className="space-y-1 my-3 relative z-10">
              <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">Total Orçado</span>
              <div className="text-2xl font-black text-white metric-value font-mono">
                <AnimatedCounter value={totalBudget} formatter={formatCurrency} />
              </div>
            </div>

            <MiniSparkline color="#eab308" trend="up" values={budgetSparkValues} />
          </div>

          {/* SATELLITE 2: Ticket Médio Fechado - Ilustração Plaina Manual & Acabamento */}
          <div className="executive-card p-6 rounded-3xl border-metallic flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute -right-2 bottom-6 opacity-25 group-hover:opacity-50 transition-opacity pointer-events-none">
              <AnimatedWoodPlane size="lg" />
            </div>
            <div className="flex items-center justify-between relative z-10">
              <div className="p-2.5 rounded-2xl bg-primary/15 border border-primary/30 text-primary">
                <AnimatedWoodPlane size="sm" className="w-7 h-6" />
              </div>
              <span className="text-[9px] font-bold font-mono px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                Alto Padrão
              </span>
            </div>

            <div className="space-y-1 my-3 relative z-10">
              <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">Ticket Médio (Fechado)</span>
              <div className="text-2xl font-black text-primary metric-value font-mono">
                <AnimatedCounter value={avgTicketClosed} formatter={formatCurrency} />
              </div>
            </div>

            <MiniSparkline color="#f59e0b" trend="up" values={closedSparkValues} />
          </div>

          {/* SATELLITE 3: Taxa de Conversão - Ilustração Parafusadeira Profissional */}
          <div className="executive-card p-6 rounded-3xl border-metallic flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute right-0 bottom-5 opacity-25 group-hover:opacity-50 transition-opacity pointer-events-none">
              <AnimatedCordlessDrill size="md" />
            </div>
            <div className="flex items-center justify-between relative z-10">
              <div className="p-2.5 rounded-2xl bg-amber-400/15 border border-amber-400/30 text-amber-300">
                <AnimatedCordlessDrill size="sm" className="w-7 h-6" />
              </div>
              <span className="text-[9px] font-bold font-mono px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                Meta: 25%
              </span>
            </div>

            <div className="space-y-1 my-3 relative z-10">
              <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">Taxa de Conversão</span>
              <div className="text-2xl font-black text-white metric-value font-mono">
                {conversionRate}% <span className="text-xs text-muted-foreground font-normal">({numClosed}/{numBudgets})</span>
              </div>
            </div>

            <div className="w-full bg-black/30 h-2 rounded-full overflow-hidden border border-amber-500/20 mt-2">
              <div className="bg-amber-400 h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(conversionRate, 100)}%` }} />
            </div>
          </div>

          {/* SATELLITE 4: Perdidos / Congelados - Ilustração Chapas MDF & Grampo Sargento */}
          <div className="executive-card p-6 rounded-3xl border-metallic flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute -right-2 bottom-6 opacity-25 group-hover:opacity-50 transition-opacity pointer-events-none">
              <AnimatedMdfPlanksAndClamps size="md" />
            </div>
            <div className="flex items-center justify-between relative z-10">
              <div className="p-2.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400">
                <AnimatedMdfPlanksAndClamps size="sm" className="w-7 h-6" />
              </div>
              <span className="text-[9px] font-bold font-mono px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300">
                {numLost} represados
              </span>
            </div>

            <div className="space-y-1 my-3 relative z-10">
              <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">Perdidos / Congelados</span>
              <div className="text-2xl font-black text-rose-400 metric-value font-mono">
                <AnimatedCounter value={lostSalesValue} formatter={formatCurrency} />
              </div>
            </div>

            <MiniSparkline color="#f43f5e" trend="down" values={lostSparkValues} />
          </div>

          {/* SATELLITE 5: Tarefas Operacionais da Fábrica (Spans full width) com Formão, Malho, Parafusadeira e Serrote */}
          <div className="md:col-span-3 lg:col-span-4 executive-card p-6 rounded-3xl border-metallic wood-ruler-top flex flex-col sm:flex-row items-center justify-between gap-4 relative overflow-hidden group">
            <div className="flex items-center gap-4 relative z-10">
              <div className="p-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-400 flex items-center justify-center">
                <AnimatedHammerAndChisel size="sm" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm sm:text-base font-extrabold text-white tracking-tight">Oficina & Chão de Fábrica • Corte, Usinagem & Montagem</h4>
                  <span className="text-[9px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 hidden md:inline-block">
                    Bancada Completa
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  <strong className="text-emerald-400 font-mono">{totalPendingTasks} tarefas</strong> ativas em plano de corte, fitagem, montagem de caixas e instalação.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 relative z-10">
              <div className="hidden lg:flex items-center gap-2 bg-[#26170b]/60 px-3 py-1.5 rounded-2xl border border-amber-500/25">
                <AnimatedWoodPlane size="sm" />
                <AnimatedCordlessDrill size="sm" />
                <AnimatedHandsaw size="sm" animate={true} showSawdust={true} />
              </div>
              <Link
                to="/admin/tarefas"
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-600/40 to-amber-500/25 hover:from-amber-600/60 hover:to-amber-500/40 text-amber-100 border border-amber-400/40 text-xs font-bold tracking-wider uppercase transition-all flex items-center gap-1.5 shrink-0 hover:scale-105 active:scale-95 shadow-lg"
              >
                <span>Abrir Bancada Fabril</span>
                <ArrowRight className="h-3.5 w-3.5 text-primary" />
              </Link>
            </div>
          </div>
        </div>

        {/* Live Activity Feed - Movimentações Corporativas em Tempo Real */}
        <div className="executive-card p-6 rounded-[2.5rem] border-metallic space-y-4">
          <div className="flex items-center justify-between border-b border-white/5 pb-4">
            <div className="flex items-center gap-2.5">
              <Activity className="h-4 w-4 text-primary animate-pulse" />
              <h3 className="text-xs font-black uppercase tracking-widest text-white">
                Telemetria & Atividades Recentes
              </h3>
            </div>
            <span className="text-[9px] font-mono text-emerald-400 uppercase tracking-wider flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping" />
              Live Updates
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(recentSales || []).slice(0, 2).map((sale) => (
              <div key={sale.id} className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 hover:border-primary/20 transition-colors flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 shrink-0">
                    <DollarSign className="h-4 w-4" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-bold text-white truncate">{sale.clientName}</span>
                    <span className="text-[10px] text-muted-foreground truncate">{sale.projectName || sale.product || "Projeto Planejado"}</span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs font-mono font-bold text-primary block">{formatCurrency(sale.totalValue)}</span>
                  <span className="text-[8px] uppercase tracking-wider text-muted-foreground">{STATUS_LABELS[sale.status] || sale.status}</span>
                </div>
              </div>
            ))}

            {(recentTasks || []).slice(0, 2).map((task) => (
              <div key={task.id} className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 hover:border-emerald-500/20 transition-colors flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 shrink-0">
                    <CheckSquare className="h-4 w-4" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-bold text-white truncate">{task.title}</span>
                    <span className="text-[10px] text-muted-foreground truncate">{task.project_name || "Produção"}</span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[9px] uppercase font-bold text-amber-400 px-2 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/20">
                    {task.priority === 'high' ? 'Crítica' : 'Normal'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* GRÁFICO 1: BANCADA DE DESEMPENHO COMERCIAL & CORTE DE METAS */}
        <PremiumCard className="rounded-[2.5rem] luxury-shadow overflow-hidden group border border-amber-500/30">
          {/* Régua Milimetrada de Marcenaria no Topo */}
          <div className="flex items-center justify-between px-4 py-1.5 mb-5 rounded-xl bg-[#1e1209]/90 border border-amber-500/20 text-[9px] font-mono text-amber-300/60 select-none overflow-hidden">
            <span>0mm</span>
            <span>| 450mm</span>
            <span>| 900mm</span>
            <span className="text-amber-400 font-bold">⚡ GABARITO DE CORTE COMERCIAL ({titleSuffix})</span>
            <span>| 1850mm</span>
            <span>| 2750mm</span>
          </div>

          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-500/15 border border-amber-500/30 rounded-2xl text-amber-400">
                <SpinningSawBlade size="sm" className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-luxury uppercase tracking-wider text-white">
                  Bancada de Desempenho Comercial ({titleSuffix})
                </h3>
                <p className="text-[10px] font-mono text-muted-foreground">
                  Linha laser de corte de meta: <strong className="text-amber-300">{formatCurrency(chartTargetReference)}</strong> {isDaily ? "/ dia" : "/ mês"}
                </p>
              </div>
            </div>

            {/* Seletores Interativos: Modo do Gráfico + Filtro de Etapas para não poluir */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-[#1e1209]/80 p-1 rounded-xl border border-amber-500/25">
                <button
                  type="button"
                  onClick={() => setSalesSeriesFilter("focus")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                    salesSeriesFilter === "focus"
                      ? "bg-amber-500 text-black shadow"
                      : "text-amber-100/70 hover:text-white"
                  )}
                >
                  Foco Fechamento
                </button>
                <button
                  type="button"
                  onClick={() => setSalesSeriesFilter("closed")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                    salesSeriesFilter === "closed"
                      ? "bg-emerald-500 text-black shadow"
                      : "text-amber-100/70 hover:text-white"
                  )}
                >
                  Só Fechados
                </button>
                <button
                  type="button"
                  onClick={() => setSalesSeriesFilter("all")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                    salesSeriesFilter === "all"
                      ? "bg-primary text-black shadow"
                      : "text-amber-100/70 hover:text-white"
                  )}
                >
                  Funil Completo (5)
                </button>
              </div>

              <div className="flex items-center gap-1 bg-[#1e1209]/80 p-1 rounded-xl border border-amber-500/25">
                <button
                  type="button"
                  onClick={() => setSalesChartMode("area")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                    salesChartMode === "area"
                      ? "bg-amber-400/20 text-amber-300 border border-amber-400/40"
                      : "text-muted-foreground hover:text-white"
                  )}
                >
                  🌊 Curvas Laser
                </button>
                <button
                  type="button"
                  onClick={() => setSalesChartMode("bars")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                    salesChartMode === "bars"
                      ? "bg-amber-400/20 text-amber-300 border border-amber-400/40"
                      : "text-muted-foreground hover:text-white"
                  )}
                >
                  🪵 Tábuas MDF
                </button>
              </div>
            </div>
          </div>

          <ResponsiveContainer width="100%" height={350}>
            {salesChartMode === "area" ? (
              <AreaChart data={chartData}>
                <defs>
                  <filter id="neon-glow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <linearGradient id="colorFechado" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--kanban-fechado))" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="hsl(var(--kanban-fechado))" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorAndamento" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.38} />
                    <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorCongelado" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--kanban-congelado))" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="hsl(var(--kanban-congelado))" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorPosVenda" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--kanban-pos_venda))" stopOpacity={0.38} />
                    <stop offset="95%" stopColor="hsl(var(--kanban-pos_venda))" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorNaoFechou" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--kanban-nao_fechou))" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="hsl(var(--kanban-nao_fechou))" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(251, 191, 36, 0.08)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} stroke="transparent" />
                <YAxis
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  stroke="transparent"
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v.toString())}
                />
                <Tooltip
                  formatter={(value: number) => formatCurrency(value)}
                  contentStyle={{
                    backgroundColor: "rgba(32, 19, 10, 0.95)",
                    backdropFilter: "blur(12px)",
                    border: "1px solid rgba(245, 158, 11, 0.35)",
                    borderRadius: "16px",
                    fontSize: 12,
                    boxShadow: "0 12px 24px -4px rgba(0, 0, 0, 0.7)",
                  }}
                  cursor={{ stroke: "#f59e0b", strokeWidth: 1, strokeDasharray: "4 4" }}
                />
                <Legend iconType="circle" wrapperStyle={{ paddingTop: "18px", fontSize: "11px", fontWeight: "bold", textTransform: "uppercase", letterSpacing: "0.08em" }} />
                <ReferenceLine
                  y={chartTargetReference}
                  stroke="#fbbf24"
                  strokeDasharray="6 4"
                  strokeWidth={1.5}
                  label={{
                    value: `⚡ Corte Meta (${formatCurrency(chartTargetReference)})`,
                    position: "insideTopRight",
                    fill: "#fcd34d",
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                />
                <Area type="monotone" dataKey="Fechado" name="Vendas Fechadas" stroke="hsl(var(--kanban-fechado))" strokeWidth={3} fillOpacity={1} fill="url(#colorFechado)" filter="url(#neon-glow)" />
                {(salesSeriesFilter === "focus" || salesSeriesFilter === "all") && (
                  <Area type="monotone" dataKey="Em Andamento" name="Em Negociação / Pipeline" stroke="hsl(var(--primary))" strokeWidth={2.5} fillOpacity={1} fill="url(#colorAndamento)" filter="url(#neon-glow)" />
                )}
                {salesSeriesFilter === "all" && (
                  <>
                    <Area type="monotone" dataKey="Congelado" stroke="hsl(var(--kanban-congelado))" strokeWidth={1.5} fillOpacity={1} fill="url(#colorCongelado)" />
                    <Area type="monotone" dataKey="Não Fechou" stroke="hsl(var(--kanban-nao_fechou))" strokeWidth={1.5} fillOpacity={1} fill="url(#colorNaoFechou)" />
                  </>
                )}
              </AreaChart>
            ) : (
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(251, 191, 36, 0.08)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} stroke="transparent" />
                <YAxis
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  stroke="transparent"
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v.toString())}
                />
                <Tooltip
                  formatter={(value: number) => formatCurrency(value)}
                  contentStyle={{
                    backgroundColor: "rgba(32, 19, 10, 0.95)",
                    border: "1px solid rgba(245, 158, 11, 0.35)",
                    borderRadius: "16px",
                    fontSize: 12,
                  }}
                />
                <Legend iconType="circle" wrapperStyle={{ paddingTop: "18px", fontSize: "11px", fontWeight: "bold", textTransform: "uppercase" }} />
                <ReferenceLine
                  y={chartTargetReference}
                  stroke="#fbbf24"
                  strokeDasharray="6 4"
                  strokeWidth={1.5}
                />
                <Bar dataKey="Fechado" name="Vendas Fechadas" fill="#10b981" radius={[6, 6, 0, 0]} />
                {(salesSeriesFilter === "focus" || salesSeriesFilter === "all") && (
                  <Bar dataKey="Em Andamento" name="Em Negociação / Pipeline" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                )}
                {salesSeriesFilter === "all" && (
                  <>
                    <Bar dataKey="Congelado" stackId="c" fill="#64748b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Não Fechou" stackId="c" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                  </>
                )}
              </BarChart>
            )}
          </ResponsiveContainer>
        </PremiumCard>

        {/* NOVO GRÁFICO DE MARCENARIA: PLANO DE CORTE & RENTABILIDADE POR AMBIENTE MOVELEIRO */}
        <div className="executive-card p-6 sm:p-8 rounded-[2.5rem] border-metallic relative overflow-hidden space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-amber-500/20 pb-5">
            <div className="flex items-center gap-3.5">
              <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-400">
                <AnimatedCabinet3D size="sm" className="w-7 h-7" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[9px] font-mono font-black uppercase tracking-widest bg-amber-500/20 text-amber-300 border border-amber-500/35">
                    🪵 DNA Moveleiro • Chapas & Ambientes
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">{titleSuffix}</span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white tracking-tight mt-1">
                  Mapa de Produção & Faturamento por Ambiente Planejado
                </h3>
                <p className="text-xs text-muted-foreground">
                  Descubra quais cômodos (Cozinha, Closet, Dormitório, Gourmet, Sala) trazem maior volume financeiro e ticket médio para a marcenaria
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 bg-[#1e1209]/85 p-1 rounded-xl border border-amber-500/30 self-start lg:self-auto">
              <button
                type="button"
                onClick={() => setEnvChartMetric("revenue")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                  envChartMetric === "revenue" ? "bg-amber-500 text-black shadow" : "text-amber-100/70 hover:text-white"
                )}
              >
                💰 Volume (R$)
              </button>
              <button
                type="button"
                onClick={() => setEnvChartMetric("ticket")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                  envChartMetric === "ticket" ? "bg-amber-500 text-black shadow" : "text-amber-100/70 hover:text-white"
                )}
              >
                📐 Ticket Médio
              </button>
              <button
                type="button"
                onClick={() => setEnvChartMetric("count")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase transition-all",
                  envChartMetric === "count" ? "bg-amber-500 text-black shadow" : "text-amber-100/70 hover:text-white"
                )}
              >
                📦 Nº de Ambientes
              </button>
            </div>
          </div>

          {environmentWoodData.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              {/* Gráfico Visual de Barras Estilo Pranchas de MDF */}
              <div className="lg:col-span-6 h-[310px] bg-[#1a0f07]/70 p-4 rounded-3xl border border-amber-500/20">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={environmentWoodData} layout="vertical" margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(251, 191, 36, 0.08)" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 10, fill: "#d6c5b3" }}
                      stroke="transparent"
                      tickFormatter={(v) =>
                        envChartMetric === "count"
                          ? `${v}`
                          : v >= 1000
                          ? `R$ ${(v / 1000).toFixed(0)}k`
                          : `R$ ${v}`
                      }
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={135}
                      tick={{ fontSize: 11, fill: "#fef3c7", fontWeight: 700 }}
                      stroke="transparent"
                    />
                    <Tooltip
                      formatter={(value: number, name: string) =>
                        envChartMetric === "count" ? [`${value} projetos`, name] : [formatCurrency(value), name]
                      }
                      contentStyle={{
                        backgroundColor: "rgba(32, 19, 10, 0.96)",
                        border: "1px solid rgba(245, 158, 11, 0.4)",
                        borderRadius: "14px",
                        fontSize: 12,
                      }}
                    />
                    {envChartMetric === "revenue" ? (
                      <>
                        <Bar dataKey="Fechado" stackId="env" fill="#10b981" radius={[0, 4, 4, 0]} barSize={22} />
                        <Bar dataKey="Em Orçamento" stackId="env" fill="#f59e0b" radius={[0, 6, 6, 0]} barSize={22} />
                      </>
                    ) : envChartMetric === "ticket" ? (
                      <Bar dataKey="Ticket Médio" fill="#f59e0b" radius={[0, 6, 6, 0]} barSize={22} />
                    ) : (
                      <Bar dataKey="Projetos" fill="#eab308" radius={[0, 6, 6, 0]} barSize={22} />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Pranchas de Marcenaria Detalhadas com Acabamento MDF e Escala */}
              <div className="lg:col-span-6 space-y-3">
                {environmentWoodData.slice(0, 5).map((env) => {
                  const widthPct = Math.max(8, Math.round((env.totalRevenue / maxEnvRevenue) * 100));
                  return (
                    <div
                      key={env.key}
                      className="p-3.5 rounded-2xl bg-[#24150a]/85 border border-amber-500/25 hover:border-amber-400/60 transition-all space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-lg">{env.icon}</span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black uppercase tracking-tight text-white truncate">
                                {env.name}
                              </span>
                              <span className="text-[9px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/25 hidden sm:inline-block">
                                Padrão: {env.grain}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-muted-foreground block">
                              {env.totalCount} {env.totalCount === 1 ? "projeto" : "projetos"} ({env.closedCount} fechados • {env.conversion}% conv.)
                            </span>
                          </div>
                        </div>

                        <div className="text-right font-mono shrink-0">
                          <span className="text-xs sm:text-sm font-black text-amber-400 block">
                            {formatCurrency(env.totalRevenue)}
                          </span>
                          <span className="text-[9px] text-emerald-400 font-bold">
                            Ticket: {formatCurrency(env["Ticket Médio"])}
                          </span>
                        </div>
                      </div>

                      {/* Tábua de Madeira com Veios e Linha de Corte */}
                      <div className="w-full h-3 rounded-lg bg-black/50 border border-amber-500/20 overflow-hidden relative p-0.5">
                        <div
                          className="h-full rounded-md transition-all duration-700 relative"
                          style={{
                            width: `${widthPct}%`,
                            background: `linear-gradient(90deg, #92400e 0%, ${env.woodTone} 70%, #fde68a 100%)`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-10 text-center text-xs font-mono text-muted-foreground uppercase tracking-widest border border-dashed border-amber-500/20 rounded-2xl">
              Cadastre negócios com o nome do ambiente (Cozinha, Closet, Quarto, Gourmet) para visualizar o plano de corte comercial.
            </div>
          )}
        </div>

        {/* BI 360°: Funil de Conversão, Velocidade, Forecast Ponderado, Perdas e Parcerias */}
        <ExecutiveBIAnalytics
          sales={filteredSales}
          titleSuffix={titleSuffix}
          salesGoal={salesGoal}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="border border-white/10 backdrop-blur-xl bg-card/60 shadow-xl rounded-[2.5rem]">
            <CardContent className="p-6">
              <h3 className="text-sm font-semibold mb-4 text-muted-foreground uppercase tracking-wider">
                Eficiência por Canal ({titleSuffix})
              </h3>
              {channelData.length > 0 || allChannelData.length > 0 ? (
                <div className="space-y-4">
                  {allChannelData.map((channel) => {
                    const closedData = channelData.find(c => c.name === channel.name);
                    const closedValue = closedData ? closedData.value : 0;
                    const conversion = channel.value > 0 ? ((closedValue / channel.value) * 100).toFixed(0) : 0;

                    return (
                      <div key={channel.name} className="flex flex-col gap-1.5 p-3 rounded-xl bg-muted/40 border border-muted/50 hover:border-primary/20 transition-colors">
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-sm tracking-tight">{channel.name}</span>
                          <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full font-black">{conversion}% Conv.</span>
                        </div>
                        <div className="flex justify-between items-center text-xs text-muted-foreground">
                          <span>{channel.value} Leads gerados</span>
                          <span className="font-semibold text-emerald-400">
                            {closedValue} Fechados {closedData?.revenue ? `(${formatCurrency(closedData.revenue)})` : ""}
                          </span>
                        </div>
                        <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden mt-1">
                          <div className="bg-primary h-full rounded-full" style={{ width: `${conversion}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-center text-muted-foreground py-8">
                  Nenhuma venda fechada registrada neste período.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="border border-white/10 backdrop-blur-xl bg-card/60 shadow-xl rounded-[2.5rem]">
            <CardContent className="p-6">
              <h3 className="text-sm font-semibold mb-4 text-muted-foreground uppercase tracking-wider">
                Total de Orçamentos por Canal ({titleSuffix})
              </h3>
              {allChannelData.length > 0 ? (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={allChannelData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={80}
                        fill="#82ca9d"
                        paddingAngle={5}
                        dataKey="value"
                        label={({ name, percentage }) => `${name} (${percentage}%)`}
                      >
                        {allChannelData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number, _name: string, props: any) => [`${value} Leads (${props.payload.percentage}%)`, props.payload.name]}
                        contentStyle={{
                          backgroundColor: 'rgba(18, 12, 8, 0.96)',
                          border: '1px solid rgba(245, 158, 11, 0.45)',
                          borderRadius: '12px',
                          boxShadow: '0 12px 24px rgba(0, 0, 0, 0.7)',
                        }}
                        itemStyle={{ color: '#f8fafc', fontWeight: 800, fontSize: '12px' }}
                        labelStyle={{ color: '#fbbf24', fontWeight: 800 }}
                      />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-center text-muted-foreground py-8">
                  Nenhum orçamento registrado neste período.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="glass-card rounded-[2.5rem] luxury-shadow overflow-hidden group">
          <CardHeader className="p-8 pb-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/10 rounded-lg">
                  <CheckSquare className="h-5 w-5 text-emerald-500" />
                </div>
                <h3 className="text-sm font-bold text-luxury uppercase tracking-[0.3em] text-emerald-500/80">
                  Próximas Tarefas
                </h3>
              </div>
              <Link to="/admin/tarefas" className="text-[10px] font-black uppercase tracking-widest text-primary hover:text-primary/80 flex items-center gap-2 transition-colors">
                Ver Todas <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="p-8 pt-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {recentTasks.length > 0 ? (
                recentTasks.map((task) => (
                  <div key={task.id} className="p-4 rounded-2xl bg-white/5 border border-white/5 hover:border-emerald-500/20 transition-all group/task flex flex-col justify-between h-full">
                    <div className="flex items-start gap-3">
                      <Circle className="h-5 w-5 text-muted-foreground mt-0.5 group-hover/task:text-emerald-500 transition-colors" />
                      <div className="space-y-1">
                        <div className="flex flex-col">
                            <span className="text-[9px] font-black uppercase text-primary tracking-widest mb-0.5">{task.project_name || "Geral"}</span>
                            <p className="text-sm font-bold text-luxury group-hover/task:text-primary transition-colors leading-tight">{task.title}</p>
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <span className={cn(
                            "text-[8px] font-black uppercase tracking-widest px-1.5 py-0 rounded",
                            task.priority === 'high' ? 'bg-rose-500 text-white' : 
                            task.priority === 'normal' ? 'bg-amber-500 text-white' : 'bg-emerald-500 text-white'
                          )}>
                            {task.priority}
                          </span>
                          {task.due_date && (
                             <span className="text-[8px] font-bold text-muted-foreground/60 uppercase tracking-widest">
                               {task.due_date}
                             </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="col-span-full py-8 text-center bg-white/5 rounded-2xl border border-dashed border-white/10">
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Nenhuma tarefa pendente no momento</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-1000">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
           <div className="space-y-1">
              <h3 className="text-xl font-black text-luxury tracking-tight shimmer-gold">Performance Analítica</h3>
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground opacity-60">Visão Geral de Resultados & ROI</p>
           </div>
          <Tabs value={viewType} onValueChange={(v) => setViewType(v as any)}>
            <TabsList className="bg-white/5 border border-white/5 h-12 p-1 rounded-xl luxury-shadow backdrop-blur-md flex-wrap">
              <TabsTrigger value="q4" className="text-[10px] font-black uppercase tracking-widest px-4 sm:px-5 h-full rounded-lg data-[state=active]:bg-amber-500 data-[state=active]:text-black transition-all">🔥 Reta Final (4º Tri)</TabsTrigger>
              <TabsTrigger value="h2" className="text-[10px] font-black uppercase tracking-widest px-4 sm:px-5 h-full rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">2º Semestre</TabsTrigger>
              <TabsTrigger value="yearly" className="text-[10px] font-black uppercase tracking-widest px-4 sm:px-5 h-full rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">Anual</TabsTrigger>
              <TabsTrigger value="monthly" className="text-[10px] font-black uppercase tracking-widest px-4 sm:px-5 h-full rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">Mensal</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <Select value={selectedYear} onValueChange={setSelectedYear}>
          <SelectTrigger className="w-[140px] h-12 glass-card border-white/5 rounded-xl font-black text-[11px] uppercase tracking-widest luxury-shadow">
            <SelectValue placeholder="Ano" />
          </SelectTrigger>
          <SelectContent className="glass-card border-white/10 backdrop-blur-xl">
            {years.map(y => (
              <SelectItem key={y} value={y} className="font-bold text-[11px] uppercase">{y}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {viewType === "monthly" ? (
        <Tabs defaultValue={String(new Date().getMonth())} className="w-full">
          <TabsList className="w-full justify-start overflow-x-auto h-16 mb-8 bg-white/5 border border-white/5 p-2 rounded-2xl luxury-shadow backdrop-blur-md hide-scrollbar">
            {MONTH_NAMES.map((month, index) => (
              <TabsTrigger key={month} value={String(index)} className="min-w-[80px] h-full rounded-xl font-black text-[10px] uppercase tracking-widest data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all duration-300">
                {month}
              </TabsTrigger>
            ))}
          </TabsList>

          {MONTH_NAMES.map((month, index) => {
            const monthSales = getFilteredSales(selectedYear, index);
            const dailyData = getDailyData(monthSales, parseInt(selectedYear), index);
            return (
              <TabsContent key={month} value={String(index)}>
                {renderDashboardContent(monthSales, `${month} ${selectedYear}`, dailyData, true, selectedYear, index, 1)}
              </TabsContent>
            );
          })}
        </Tabs>
      ) : viewType === "q4" ? (
        <div className="mt-2">
          {renderDashboardContent(
            getFilteredSales(selectedYear, undefined, [9, 10, 11]),
            `4º Trimestre (Out–Dez) ${selectedYear}`,
            getYearlyGraphData(selectedYear, [9, 10, 11]),
            false,
            selectedYear,
            undefined,
            3,
            [9, 10, 11]
          )}
        </div>
      ) : viewType === "h2" ? (
        <div className="mt-2">
          {renderDashboardContent(
            getFilteredSales(selectedYear, undefined, [6, 7, 8, 9, 10, 11]),
            `2º Semestre (Jul–Dez) ${selectedYear}`,
            getYearlyGraphData(selectedYear, [6, 7, 8, 9, 10, 11]),
            false,
            selectedYear,
            undefined,
            6,
            [6, 7, 8, 9, 10, 11]
          )}
        </div>
      ) : (
        <div className="mt-2">
          {renderDashboardContent(
            getFilteredSales(selectedYear),
            `Ano ${selectedYear}`,
            getYearlyGraphData(selectedYear),
            false,
            selectedYear,
            undefined,
            12
          )}
        </div>
      )}
    </div>
  );
};

export default Dashboard;
