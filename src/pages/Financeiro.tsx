import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, TrendingUp, TrendingDown, DollarSign, Search, ChevronLeft, ChevronRight, Users, Calendar, AlertTriangle, Receipt, FileSearch, Package, Target, Printer, Clock, Sparkles, Upload, Zap, CreditCard } from "lucide-react";
import { useState, useMemo, useEffect, Fragment } from "react";
import { useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Transaction, CATEGORIES, SUBCATEGORIES, PAYMENT_METHODS, classifyTransactionForDRE, DREGroupKey, DRE_CANONICAL_GROUPS, standardizeDRESubcategory } from "@/types/finance";
import TransactionTable from "@/components/crm/TransactionTable";
import TransactionFormDialog from "@/components/crm/TransactionFormDialog";
import AssetFormDialog from "@/components/crm/AssetFormDialog";
import { Asset } from "@/types/asset";
import { ServiceOrder } from "@/types/serviceOrder";
import { ServiceExpense } from "@/types/serviceExpense";
import ServiceExpenseFormDialog from "@/components/crm/ServiceExpenseFormDialog";
import { supabase } from "@/lib/supabase";
import { Pencil, Trash2 } from "lucide-react";

// New specialized components
import DashboardTab from "@/components/financeiro/DashboardTab";
import DRETab from "@/components/financeiro/DRETab";
import ConciliationTab from "@/components/financeiro/ConciliationTab";
import AssetsTab from "@/components/financeiro/AssetsTab";
import ServiceExpensesTab from "@/components/financeiro/ServiceExpensesTab";
import NotaFiscalTab from "@/components/financeiro/NotaFiscalTab";
import PartialPaymentDialog from "@/components/financeiro/PartialPaymentDialog";
import { ModuleHeader } from "@/components/ui/ModuleHeader";
import { AnimatedBankBuilding } from "@/components/ui/SectorArt";

// Cache em memória de alta velocidade (Stale-While-Revalidate) para abertura instantânea (0ms) ao voltar para a tela
const financeMemoryCache: {
  transactions: Transaction[];
  assets: Asset[];
  serviceOrders: ServiceOrder[];
  serviceExpenses: ServiceExpense[];
  transactionAllocations: any[];
  sales: any[];
  lastFetchedAt: number;
} = {
  transactions: [],
  assets: [],
  serviceOrders: [],
  serviceExpenses: [],
  transactionAllocations: [],
  sales: [],
  lastFetchedAt: 0,
};

const Financeiro = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [transactions, setTransactions] = useState<Transaction[]>(() => financeMemoryCache.transactions);
  const [assets, setAssets] = useState<Asset[]>(() => financeMemoryCache.assets);
  const [serviceOrders, setServiceOrders] = useState<ServiceOrder[]>(() => financeMemoryCache.serviceOrders);
  const [serviceExpenses, setServiceExpenses] = useState<ServiceExpense[]>(() => financeMemoryCache.serviceExpenses);
  const [transactionAllocations, setTransactionAllocations] = useState<any[]>(() => financeMemoryCache.transactionAllocations);
  const [sales, setSales] = useState<any[]>(() => financeMemoryCache.sales);

  // Sincroniza alterações locais imediatamente com o cache em memória
  useEffect(() => { financeMemoryCache.transactions = transactions; }, [transactions]);
  useEffect(() => { financeMemoryCache.assets = assets; }, [assets]);
  useEffect(() => { financeMemoryCache.serviceOrders = serviceOrders; }, [serviceOrders]);
  useEffect(() => { financeMemoryCache.serviceExpenses = serviceExpenses; }, [serviceExpenses]);
  useEffect(() => { financeMemoryCache.transactionAllocations = transactionAllocations; }, [transactionAllocations]);
  useEffect(() => { financeMemoryCache.sales = sales; }, [sales]);

  useEffect(() => {
    const now = Date.now();
    // Se já tem cache recente (< 45s), exibe na hora (0ms) e evita recarregar tudo do zero sem necessidade
    if (financeMemoryCache.transactions.length > 0 && now - financeMemoryCache.lastFetchedAt < 45000) {
      return;
    }
    financeMemoryCache.lastFetchedAt = now;
    Promise.allSettled([
      fetchTransactions(),
      fetchAssets(),
      fetchServiceOrders(),
      fetchServiceExpenses(),
      fetchSales()
    ]);
  }, []);

  // Recarrega transações imediatamente quando um lançamento rápido (IA) ou do Sócio IA for salvo
  useEffect(() => {
    const handleExternalTransactionCreated = () => {
      financeMemoryCache.lastFetchedAt = 0;
      fetchTransactions();
    };
    window.addEventListener("bjl-transaction-created", handleExternalTransactionCreated);
    return () => {
      window.removeEventListener("bjl-transaction-created", handleExternalTransactionCreated);
    };
  }, []);


  useEffect(() => {
    if (searchParams.get('today') === 'true') {
      setShowTodayOnly(true);
      setShowOverdueOnly(false);
      setShowRecentlyAdded(false);
      setShowRecentlyPaid(false);
      setActiveTab("lancamentos");
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.delete('today');
        return next;
      }, { replace: true });
    } else if (searchParams.get('overdue') === 'true') {
      setShowOverdueOnly(true);
      setShowTodayOnly(false);
      setShowRecentlyAdded(false);
      setShowRecentlyPaid(false);
      setActiveTab("lancamentos");
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.delete('overdue');
        return next;
      }, { replace: true });
    } else if (searchParams.get('new') === 'true') {
      setEditingTransaction(null);
      setDialogInitialType("expense");
      setIsDialogOpen(true);
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.delete('new');
        return next;
      }, { replace: true });
    } else if (sessionStorage.getItem("bjl_launch_invoice_id")) {
      setActiveTab("notas_fiscais");
    }
  }, [searchParams, setSearchParams]);

  const fetchSales = async () => {
    try {
      const { data, error } = await supabase.from('sales').select('*');
      if (error) throw error;
      const mapped = (data || []).map((item: any) => ({
        id: item.id,
        clientName: item.client_name,
        product: item.product,
        quantity: item.quantity,
        unitPrice: Number(item.unit_price),
        totalValue: Number(item.total_value),
        status: item.status,
        closedDate: item.closed_date,
        createdAt: item.created_at,
      }));
      setSales(mapped);
    } catch (error) {
      console.error('Error fetching sales:', error);
    }
  };

  const fetchAllAllocationsFromDB = async () => {
    let allAllocations: any[] = [];
    let from = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
      const { data: batch, error } = await supabase
        .from('transaction_allocations')
        .select('*')
        .range(from, from + pageSize - 1);
      if (error) throw error;
      if (batch && batch.length > 0) {
        allAllocations = allAllocations.concat(batch);
        from += pageSize;
        if (batch.length < pageSize) hasMore = false;
      } else {
        hasMore = false;
      }
    }
    return allAllocations;
  };

  const fetchTransactionAllocations = async () => {
    try {
      const data = await fetchAllAllocationsFromDB();
      setTransactionAllocations(data);
    } catch (error) {
      console.error('Error fetching allocations:', error);
    }
  };

  const fetchTransactions = async () => {
    try {
      let allTransactions: any[] = [];
      let from = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const { data: batch, error: batchError } = await supabase
          .from('transactions')
          .select('*')
          .order('created_at', { ascending: false })
          .range(from, from + pageSize - 1);

        if (batchError) throw batchError;
        if (batch && batch.length > 0) {
          allTransactions = allTransactions.concat(batch);
          from += pageSize;
          if (batch.length < pageSize) {
            hasMore = false;
          }
        } else {
          hasMore = false;
        }
      }

      let allocations: any[] = [];
      try {
        allocations = await fetchAllAllocationsFromDB();
        setTransactionAllocations(allocations);
      } catch (allocError) {
        console.error('Error fetching allocations inside fetchTransactions:', allocError);
      }

      const allocationsByTxId = new Map<string, any[]>();
      (allocations || []).forEach((a: any) => {
        if (!a.transaction_id) return;
        const arr = allocationsByTxId.get(a.transaction_id) || [];
        arr.push(a);
        allocationsByTxId.set(a.transaction_id, arr);
      });

      const parseDate = (dateStr: string | null) => {
        if (!dateStr) return undefined;
        const d = new Date(dateStr + 'T12:00:00');
        return isNaN(d.getTime()) ? undefined : d;
      };

      const mappedTransactions: Transaction[] = allTransactions.map(t => {
        const txAllocations = allocationsByTxId.get(t.id) || [];
        const costSplits = txAllocations.map((a: any) => ({
          client: a.client_name,
          amount: Number(a.amount),
          description: a.description || ""
        }));

        const rawType = String(t.type || '').toLowerCase().trim();
        const normalizedType = (rawType === 'receita' || rawType === 'income') ? 'income' : 'expense';
        const rawStatus = String(t.status || '').toLowerCase().trim();
        const normalizedStatus = (rawStatus === 'pago' || rawStatus === 'paid') ? 'paid' : 'pending';

        return {
          id: t.id,
          description: t.description,
          amount: Number(t.amount),
          type: normalizedType as any,
          category: t.category || "Sem Categoria",
          subcategory: t.subcategory || "",
          service: t.service,
          contact: t.contact,
          financialInstitution: t.financial_institution,
          paymentMethod: t.payment_method,
          competenceDate: parseDate(t.competence_date) || new Date(),
          dueDate: parseDate(t.due_date) || new Date(),
          paymentDate: parseDate(t.payment_date),
          status: normalizedStatus as any,
          invoiceNumber: t.invoice_number,
          orderService: t.order_service,
          boletoUrl: t.boleto_url,
          costSplits: costSplits.length > 0 ? costSplits : undefined
        };
      });

      setTransactions(mappedTransactions);
    } catch (error) {
      console.error('Error fetching transactions:', error);
      toast.error("Erro ao carregar lançamentos.");
    }
  };

  const fetchAssets = async () => {
    try {
      const { data, error } = await supabase
        .from('assets')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const mappedAssets: Asset[] = (data || []).map(a => ({
        id: a.id,
        name: a.name,
        acquisitionDate: new Date(a.acquisition_date + 'T12:00:00'),
        value: Number(a.value),
        usefulLife: Number(a.useful_life),
        depreciationRate: a.depreciation_rate ? Number(a.depreciation_rate) : undefined
      }));

      setAssets(mappedAssets);
    } catch (error) {
      console.error('Error fetching assets:', error);
      toast.error("Erro ao carregar patrimônio.");
    }
  };

  const fetchServiceOrders = async () => {
    try {
      const { data, error } = await supabase
        .from('service_orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const mappedOrders: ServiceOrder[] = (data || []).map(o => ({
        id: o.id,
        ticketNumber: o.ticket_number || "S/N",
        openDate: new Date(o.open_date + 'T12:00:00'),
        client: o.client || "Não informado",
        type: o.type as any,
        action: o.action || "",
        status: o.status as any,
        amount: Number(o.amount) || 0,
        forecastDate: new Date(o.forecast_date + 'T12:00:00'),
        completionDate: o.completion_date ? new Date(o.completion_date + 'T12:00:00') : undefined
      })).sort((a, b) => {
        const getNum = (t?: string) => {
          if (!t) return -1;
          const m = t.match(/OS[-\s#]*(\d+)/i) || t.match(/(\d+)/);
          return m ? parseInt(m[1], 10) : -1;
        };
        const numA = getNum(a.ticketNumber);
        const numB = getNum(b.ticketNumber);
        if (numB !== numA) return numB - numA;
        return (b.ticketNumber || "").localeCompare(a.ticketNumber || "", undefined, { numeric: true });
      });

      setServiceOrders(mappedOrders);
    } catch (error) {
      console.error('Error fetching service orders:', error);
    }
  };

  const fetchServiceExpenses = async () => {
    try {
      const { data, error } = await supabase
        .from('service_expenses')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const mappedExpenses: ServiceExpense[] = (data || []).map(e => {
        const createdDate = e.created_at ? new Date(e.created_at) : new Date();
        const fallbackDateStr = !isNaN(createdDate.getTime())
          ? `${createdDate.getFullYear()}-${String(createdDate.getMonth() + 1).padStart(2, '0')}-${String(createdDate.getDate()).padStart(2, '0')}`
          : undefined;
        const mappedItems = Array.isArray(e.items)
          ? e.items.map((it: any) => ({
              ...it,
              date: it.date || fallbackDateStr
            }))
          : [];
        return {
          id: e.id,
          clientName: e.client_name,
          environment: e.environment,
          serviceValue: Number(e.service_value),
          spentValue: Number(e.spent_value),
          items: mappedItems,
          createdAt: createdDate
        };
      });

      setServiceExpenses(mappedExpenses);
    } catch (error) {
      console.error('Error fetching service expenses:', error);
      toast.error("Erro ao carregar gastos por serviços.");
    }
  };

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [dialogInitialType, setDialogInitialType] = useState<any>("expense");
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [isAssetDialogOpen, setIsAssetDialogOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [isServiceExpenseDialogOpen, setIsServiceExpenseDialogOpen] = useState(false);
  const [editingServiceExpense, setEditingServiceExpense] = useState<ServiceExpense | null>(null);
  const [activeTab, setActiveTab] = useState("dashboard");

  const combinedServiceExpenses = useMemo(() => {
    const norm = (s?: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const formatItemDate = (d?: Date | string | null) => {
      if (!d) return undefined;
      if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.substring(0, 10);
      const dt = d instanceof Date ? d : new Date(d);
      if (isNaN(dt.getTime())) return undefined;
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    };
    const txById = new Map<string, Transaction>();
    transactions.forEach(t => txById.set(t.id, t));
    const allocatedTxIds = new Set<string>();
    transactionAllocations.forEach(a => {
      if (a.transaction_id) allocatedTxIds.add(a.transaction_id);
    });

    // Guardar os IDs de alocações que foram atreladas a alguma OS
    const claimedAllocationIds = new Set<string>();
    const claimedIncomeTxIds = new Set<string>();

    // Contar quantas OS cada cliente tem para saber se o vínculo por nome do cliente é único
    const osCountByClient = new Map<string, number>();
    serviceOrders.forEach(os => {
      const cClean = norm(os.client);
      if (cClean && cClean !== 'não informado') {
        osCountByClient.set(cClean, (osCountByClient.get(cClean) || 0) + 1);
      }
    });

    const mappedProjects: ServiceExpense[] = serviceOrders.map(os => {
      const ticketClean = norm(os.ticketNumber);
      const clientClean = norm(os.client);
      const actionClean = norm(os.action);
      const osFullString = norm(`${os.ticketNumber} - ${os.client}${os.action ? ` (${os.action})` : ''}`);

      const osAllocations = transactionAllocations.filter(a => {
        if (!a.client_name || (a.id && claimedAllocationIds.has(a.id))) return false;
        const aName = norm(a.client_name);

        // Se o rateio especifica um número de OS (ex: OS-028), vincula apenas à OS correspondente
        const osMatchesInAlloc = Array.from(aName.matchAll(/\bos[-\s#]*(\d+(?:-\d+)?)\b/gi)).map(m => m[1].replace(/^0+(?=\d)/, ""));
        const osTargetToken = Array.from(ticketClean.matchAll(/\bos[-\s#]*(\d+(?:-\d+)?)\b/gi)).map(m => m[1].replace(/^0+(?=\d)/, ""))[0] || (ticketClean.match(/\d+/)?.[0]?.replace(/^0+(?=\d)/, "") || "");
        if (osMatchesInAlloc.length > 0 && osTargetToken) {
          return osMatchesInAlloc.includes(osTargetToken);
        }

        // 1. Igualdade exata da string completa ou nome do cliente
        if (aName === osFullString || aName === clientClean) return true;
        // 2. Número da OS (ex: "OS-028" contido em "OS-028 - Gracinha (COZINHA)")
        if (ticketClean && ticketClean !== 's/n' && aName.includes(ticketClean)) return true;
        // 3. Cliente + Ambiente
        if (clientClean && aName.includes(clientClean) && actionClean && aName.includes(actionClean)) return true;
        return false;
      });

      osAllocations.forEach(a => {
        if (a.id) claimedAllocationIds.add(a.id);
      });

      const allocCost = osAllocations.reduce((acc, a) => acc + Number(a.amount), 0);

      const manualExpenses = serviceExpenses.filter(e => {
        const eClient = norm(e.clientName);
        const eEnv = norm(e.environment);
        if (clientClean && eClient === clientClean && actionClean && eEnv === actionClean) return true;
        if (ticketClean && ticketClean !== 's/n' && eClient.startsWith(ticketClean)) return true;
        return false;
      });
      const manualCost = manualExpenses.reduce((acc, e) => acc + e.spentValue, 0);

      // Receitas (parcelas pagas e pendentes do cliente) vinculadas a esta OS
      const osTargetToken = Array.from(ticketClean.matchAll(/\bos[-\s#]*(\d+(?:-\d+)?)\b/gi)).map(m => m[1].replace(/^0+(?=\d)/, ""))[0] || (ticketClean.match(/\d+/)?.[0]?.replace(/^0+(?=\d)/, "") || "");
      const osIncomeTransactions = transactions.filter(t => {
        if (t.type !== 'income') return false;
        if (t.category === 'Transferência' || t.category === 'Empréstimos e Financiamentos') return false;
        if (claimedIncomeTxIds.has(t.id)) return false;

        const txOsText = norm(`${t.orderService || ''} ${t.service || ''} ${t.description || ''}`);
        const txOsTokens = Array.from(txOsText.matchAll(/\bos[-\s#]*(\d+(?:-\d+)?)\b/gi)).map(m => m[1].replace(/^0+(?=\d)/, ""));

        if (txOsTokens.length > 0 && osTargetToken) {
          return txOsTokens.includes(osTargetToken);
        }

        if (ticketClean && ticketClean !== 's/n') {
          if (
            (t.orderService && norm(t.orderService).includes(ticketClean)) ||
            (t.service && norm(t.service).includes(ticketClean)) ||
            (t.description && norm(t.description).includes(ticketClean))
          ) {
            return true;
          }
        }

        // Se a transação tem outra OS explícita, não vincula pelo nome do cliente
        if (txOsTokens.length > 0) return false;

        const contactClean = norm(t.contact);
        const matchesClient = clientClean && clientClean !== 'não informado' && (
          contactClean === clientClean ||
          (t.description && norm(t.description).includes(`- ${clientClean}`))
        );

        if (matchesClient) {
          // Se o cliente tem mais de uma OS, checar se o ambiente/ação consta na descrição ou se é a OS mais recente
          if ((osCountByClient.get(clientClean) || 0) > 1 && actionClean) {
            if (txOsText.includes(actionClean)) return true;
          }
          return true;
        }
        return false;
      });

      osIncomeTransactions.forEach(t => claimedIncomeTxIds.add(t.id));

      const receivedValue = osIncomeTransactions
        .filter(t => t.status === 'paid')
        .reduce((acc, t) => acc + Number(t.amount), 0);

      const pendingLaunchedValue = osIncomeTransactions
        .filter(t => t.status === 'pending')
        .reduce((acc, t) => acc + Number(t.amount), 0);

      const baseRevenue = (os.amount && os.amount > 0)
        ? os.amount
        : manualExpenses.reduce((acc, e) => acc + e.serviceValue, 0);

      const revenue = baseRevenue > 0 ? baseRevenue : (receivedValue + pendingLaunchedValue);
      const pendingReceivable = revenue > 0
        ? Math.max(0, revenue - receivedValue)
        : pendingLaunchedValue;

      const incomeItems = [...osIncomeTransactions]
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
        .map(t => ({
          id: t.id,
          description: t.description,
          amount: Number(t.amount),
          status: t.status,
          dueDate: t.dueDate,
          paymentDate: t.paymentDate,
          paymentMethod: t.paymentMethod
        }));

      let items: any[] = [];
      manualExpenses.forEach(e => {
        if (e.items) items = [...items, ...e.items];
      });

      // Transações diretas vinculadas à OS (APENAS aquelas que não foram rateadas e não são notas multi-destino [Estoque / OS-... / OS-...])
      const directTransactions = transactions.filter(t => {
        if (t.type !== 'expense') return false;

        const hasSplits = (t.costSplits && t.costSplits.length > 0) || allocatedTxIds.has(t.id);
        if (hasSplits) return false;

        if (!ticketClean || ticketClean === 's/n') return false;

        const matchesOrderService = t.orderService && norm(t.orderService).includes(ticketClean);
        const matchesService = t.service && norm(t.service).includes(ticketClean);

        const descText = t.description || '';
        const hasMultiTargetBracket = /\[[^\]]*\/[^\]]*\]/.test(descText);
        const descOsTokens = new Set(
          Array.from(descText.matchAll(/\bos[-\s#]*(\d+(?:-\d+)?)\b/gi)).map(m => m[1].replace(/^0+(?=\d)/, ""))
        );
        const isMultiTargetDesc = !matchesOrderService && !matchesService && (hasMultiTargetBracket || descOsTokens.size > 1);
        const matchesDesc = !isMultiTargetDesc && descText && norm(descText).includes(ticketClean);

        const hasOtherExplicitOS =
          (t.orderService && /\bos[-\s#]*\d+/i.test(t.orderService)) ||
          (t.service && /\bos[-\s#]*\d+/i.test(t.service)) ||
          (descText && /\bos[-\s#]*\d+/i.test(descText));
        const matchesContact = !hasOtherExplicitOS && t.contact && clientClean && norm(t.contact) === clientClean;

        return matchesOrderService || matchesService || matchesDesc || (matchesContact && t.category === "Despesa com Serviço");
      });

      const directTxCost = directTransactions.reduce((acc, t) => acc + Number(t.amount), 0);

      const autoItems = osAllocations.map(a => {
        const parentTx = txById.get(a.transaction_id);
        const nfText = parentTx?.invoiceNumber ? ` (NF: ${parentTx.invoiceNumber})` : '';
        const parentDesc = parentTx?.description ? ` - ${parentTx.description}` : '';
        return {
          description: `[Rateio] ${a.description ? a.description : 'Despesa rateada'}${parentDesc}${nfText}`.trim(),
          unit: 'un',
          quantity: 1,
          unitValue: Number(a.amount),
          totalValue: Number(a.amount),
          date: formatItemDate(parentTx?.dueDate || parentTx?.competenceDate || a.created_at)
        };
      });

      const directItems = directTransactions.map(t => {
        const nfText = t.invoiceNumber ? ` (NF: ${t.invoiceNumber})` : '';
        return {
          description: `[Lançamento ${t.orderService || ''}] ${t.description || ''}${nfText}`.trim(),
          unit: 'un',
          quantity: 1,
          unitValue: Number(t.amount),
          totalValue: Number(t.amount),
          date: formatItemDate(t.dueDate || t.competenceDate)
        };
      });

      const expenseId = manualExpenses.length > 0 ? manualExpenses[0].id : `os-${os.id}`;

      return {
        id: expenseId,
        clientName: `${os.ticketNumber} - ${os.client}`,
        environment: os.action || "Geral",
        serviceValue: revenue,
        spentValue: allocCost + manualCost + directTxCost,
        receivedValue,
        pendingReceivable,
        incomeItems,
        items: items,
        autoItems: [...autoItems, ...directItems],
        createdAt: os.openDate
      };
    });

    serviceExpenses.forEach(se => {
      const seClient = norm(se.clientName);
      const seEnv = norm(se.environment);
      const matchesOS = serviceOrders.some(os => {
        const ticketClean = norm(os.ticketNumber);
        const clientClean = norm(os.client);
        const actionClean = norm(os.action);
        return (clientClean && seClient === clientClean && actionClean && seEnv === actionClean) ||
               (ticketClean && ticketClean !== "s/n" && seClient.startsWith(ticketClean));
      });
      if (!matchesOS) {
        const seIncomes = transactions.filter(t => {
          if (t.type !== 'income' || t.category === 'Transferência' || t.category === 'Empréstimos e Financiamentos') return false;
          if (claimedIncomeTxIds.has(t.id)) return false;
          return seClient && norm(t.contact) === seClient;
        });
        seIncomes.forEach(t => claimedIncomeTxIds.add(t.id));
        const recVal = seIncomes.filter(t => t.status === 'paid').reduce((acc, t) => acc + Number(t.amount), 0);
        const pendVal = se.serviceValue > 0 ? Math.max(0, se.serviceValue - recVal) : seIncomes.filter(t => t.status === 'pending').reduce((acc, t) => acc + Number(t.amount), 0);
        mappedProjects.push({
          ...se,
          receivedValue: recVal,
          pendingReceivable: pendVal,
          incomeItems: seIncomes.map(t => ({
            id: t.id,
            description: t.description,
            amount: Number(t.amount),
            status: t.status,
            dueDate: t.dueDate,
            paymentDate: t.paymentDate,
            paymentMethod: t.paymentMethod
          }))
        });
      }
    });

    // Rateios não vinculados a uma OS cadastrada (ex: ESTOQUE, ESTOQUE GERAL, ou clientes avulsos)
    const unclaimedAllocations = transactionAllocations.filter(a => {
      if (!a.client_name || !a.client_name.trim()) return false;
      if (claimedAllocationIds.has(a.id)) return false;
      return true;
    });

    const unclaimedAllocGrouped: Record<string, typeof transactionAllocations> = {};
    unclaimedAllocations.forEach(a => {
      const key = a.client_name.trim();
      if (!unclaimedAllocGrouped[key]) unclaimedAllocGrouped[key] = [];
      unclaimedAllocGrouped[key].push(a);
    });

    Object.entries(unclaimedAllocGrouped).forEach(([clientKey, allocs]) => {
      const totalSpent = allocs.reduce((acc, a) => acc + Number(a.amount), 0);
      const isEstoque = norm(clientKey).includes("estoque");
      const autoItems = allocs.map(a => {
        const parentTx = txById.get(a.transaction_id);
        const nfText = parentTx?.invoiceNumber ? ` (NF: ${parentTx.invoiceNumber})` : '';
        const parentDesc = parentTx?.description ? ` - ${parentTx.description}` : '';
        return {
          description: `[Rateio] ${a.description ? a.description : 'Despesa rateada'}${parentDesc}${nfText}`.trim(),
          unit: 'un',
          quantity: 1,
          unitValue: Number(a.amount),
          totalValue: Number(a.amount),
          date: formatItemDate(parentTx?.dueDate || parentTx?.competenceDate || a.created_at)
        };
      });

      mappedProjects.push({
        id: `unclaimed-alloc-${clientKey}`,
        clientName: isEstoque ? "🏢 ESTOQUE GERAL" : clientKey,
        environment: isEstoque ? "Material em Estoque" : "Rateio Avulso",
        serviceValue: 0,
        spentValue: totalSpent,
        items: [],
        autoItems: autoItems,
        createdAt: new Date()
      });
    });

    // Transações diretas avulsas com OS não registrada
    const unclaimedOSTransactions = transactions.filter(t => {
      if (t.type !== 'expense') return false;
      if (!t.orderService && t.category !== "Despesa com Serviço") return false;

      const hasSplits = (t.costSplits && t.costSplits.length > 0) || allocatedTxIds.has(t.id);
      if (hasSplits) return false;

      const matchedInOS = serviceOrders.some(os => {
        if (!os.ticketNumber || os.ticketNumber === "S/N") return false;
        const ticketClean = norm(os.ticketNumber);
        return (t.orderService && norm(t.orderService).includes(ticketClean)) ||
               (t.service && norm(t.service).includes(ticketClean)) ||
               (t.description && norm(t.description).includes(ticketClean)) ||
               (t.contact && norm(t.contact) === norm(os.client) && t.category === "Despesa com Serviço");
      });

      const matchedInServiceExpenses = serviceExpenses.some(se => {
        return (t.contact && norm(se.clientName).includes(norm(t.contact)));
      });

      return !matchedInOS && !matchedInServiceExpenses;
    });

    const unclaimedGrouped: Record<string, Transaction[]> = {};
    unclaimedOSTransactions.forEach(t => {
      const key = t.orderService ? t.orderService : (t.contact ? `OS - ${t.contact}` : "Outras OS");
      if (!unclaimedGrouped[key]) unclaimedGrouped[key] = [];
      unclaimedGrouped[key].push(t);
    });

    Object.entries(unclaimedGrouped).forEach(([osKey, txs]) => {
      const totalSpent = txs.reduce((acc, t) => acc + Number(t.amount), 0);
      const items = txs.map(t => {
        const nfText = t.invoiceNumber ? ` (NF: ${t.invoiceNumber})` : '';
        return {
          description: `[Lançamento] ${t.description || ''}${nfText}`,
          unit: 'un',
          quantity: 1,
          unitValue: Number(t.amount),
          totalValue: Number(t.amount),
          date: formatItemDate(t.dueDate || t.competenceDate)
        };
      });

      mappedProjects.push({
        id: `unclaimed-tx-${osKey}`,
        clientName: osKey.startsWith("OS") ? osKey : `OS ${osKey}`,
        environment: txs[0].subcategory || "Compra de Material / Serviço",
        serviceValue: 0,
        spentValue: totalSpent,
        items: [],
        autoItems: items,
        createdAt: txs[0].competenceDate || new Date()
      });
    });

    return mappedProjects.sort((a, b) => {
      const getOSNum = (name?: string) => {
        if (!name) return -1;
        const m = name.match(/\bOS[-\s#]*(\d+)/i);
        return m ? parseInt(m[1], 10) : -1;
      };
      const numA = getOSNum(a.clientName);
      const numB = getOSNum(b.clientName);
      if (numB !== numA) return numB - numA;
      return (b.clientName || "").localeCompare(a.clientName || "", undefined, { numeric: true });
    });
  }, [serviceOrders, serviceExpenses, transactionAllocations, transactions]);

  const [isPartialPaymentOpen, setIsPartialPaymentOpen] = useState(false);
  const [selectedPartialTransaction, setSelectedPartialTransaction] = useState<Transaction | null>(null);

  // Filtros
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "income" | "expense">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "pending">("all");
  const [selectedFilterMonth, setSelectedFilterMonth] = useState<string>(new Date().getMonth().toString());
  const [dateFilterType, setDateFilterType] = useState<"competence" | "due">("due");
  const [startDateFilter, setStartDateFilter] = useState<string>("");
  const [endDateFilter, setEndDateFilter] = useState<string>("");
  const [osFilter, setOsFilter] = useState("all");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showOverdueOnly, setShowOverdueOnly] = useState(false);
  const [showTodayOnly, setShowTodayOnly] = useState(false);
  const [showRecentlyAdded, setShowRecentlyAdded] = useState(false);
  const [showRecentlyPaid, setShowRecentlyPaid] = useState(false);

  // Dashboard State
  const [selectedYear, setSelectedYear] = useState<string>("2026");
  const [selectedDREYear, setSelectedDREYear] = useState<string>("2026");
  const [dreRegime, setDreRegime] = useState<'competence' | 'cash'>('competence');
  const [selectedDashMonth, setSelectedDashMonth] = useState<number | 'anual' | 'q4' | 'h2'>('q4');

  // Conciliation State
  const [selectedAccount, setSelectedAccount] = useState<string>("itau");
  const [currentDateReconciliation, setCurrentDateReconciliation] = useState<Date>(new Date());

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = (ids: string[]) => {
    setSelectedIds(prev => {
      const allSelected = ids.every(id => prev.includes(id));
      if (allSelected) {
        // Se todos os IDs passados já estão no prev, remove apenas eles
        return prev.filter(id => !ids.includes(id));
      } else {
        // Caso contrário, adiciona os que faltam (sem duplicar)
        return Array.from(new Set([...prev, ...ids]));
      }
    });
  };

  const handleBulkPay = async () => {
    if (selectedIds.length === 0) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      const { error } = await supabase
        .from('transactions')
        .update({
          status: 'paid',
          payment_date: today
        })
        .in('id', selectedIds);

      if (error) throw error;

      toast.success(`${selectedIds.length} lançamentos marcados como pagos!`);
      setSelectedIds([]);
      fetchTransactions();
    } catch (error) {
      console.error('Error in bulk payment:', error);
      toast.error("Erro ao realizar pagamento em massa.");
    }
  };

  const handlePartialPaymentSubmit = async (paidAmount: number, paymentDate: string) => {
    if (!selectedPartialTransaction) return;

    try {
      const originalTrans = selectedPartialTransaction;
      const remainingAmount = originalTrans.amount - paidAmount;

      if (remainingAmount > 0) {
        // Criar o novo lançamento pendente com o valor restante
        const newTransData = {
          description: `${originalTrans.description} (Restante)`,
          amount: remainingAmount,
          type: originalTrans.type,
          category: originalTrans.category,
          subcategory: originalTrans.subcategory,
          service: originalTrans.service,
          contact: originalTrans.contact,
          financial_institution: originalTrans.financialInstitution,
          payment_method: originalTrans.paymentMethod,
          competence_date: originalTrans.competenceDate.toISOString().split('T')[0],
          due_date: originalTrans.dueDate.toISOString().split('T')[0], // Mantém a data de vencimento original
          status: 'pending',
          invoice_number: originalTrans.invoiceNumber,
          order_service: originalTrans.orderService,
          boleto_url: originalTrans.boletoUrl
        };

        const { error: insertError } = await supabase.from('transactions').insert([newTransData]);
        if (insertError) throw insertError;
      }

      // Atualizar o original para pago
      const updateData = {
        amount: paidAmount,
        status: 'paid',
        payment_date: paymentDate
      };

      const { error: updateError } = await supabase.from('transactions').update(updateData).eq('id', originalTrans.id);
      if (updateError) throw updateError;

      toast.success("Baixa parcial realizada com sucesso!");
      fetchTransactions();
    } catch (error) {
      console.error('Error in partial payment:', error);
      toast.error("Erro ao realizar baixa parcial.");
    }
  };

  const reconciliationData = useMemo(() => {
    return transactions.filter(t => {
      const inst = t.financialInstitution?.toLowerCase() || '';
      if (selectedAccount === 'dinheiro') {
        return inst === 'dinheiro';
      } else if (selectedAccount === 'itau' || selectedAccount === 'banco_itau') {
        return inst.includes('itau') || inst.includes('itaú');
      } else if (selectedAccount === 'nubank') {
        return inst === 'nubank';
      } else if (selectedAccount === 'recarga_pay') {
        return inst.includes('recarga');
      }
      return false;
    });
  }, [transactions, selectedAccount]);

  const reconciliationDailyData = useMemo(() => {
    const year = currentDateReconciliation.getFullYear();
    const month = currentDateReconciliation.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const previousTransactions = reconciliationData.filter(t => {
      const tDate = new Date(t.paymentDate || t.dueDate);
      return tDate < firstDayOfMonth && t.status === 'paid';
    });

    const initialBalance = previousTransactions.reduce((acc, t) => {
      return acc + (t.type === 'income' ? t.amount : -t.amount);
    }, 0);

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days = [];
    let runningBalance = initialBalance;

    for (let day = 1; day <= daysInMonth; day++) {
      const currentDayDate = new Date(year, month, day);
      const dayTransactions = reconciliationData.filter(t => {
        const tDate = new Date(t.paymentDate || t.dueDate);
        return tDate.getDate() === day && tDate.getMonth() === month && tDate.getFullYear() === year && t.status === 'paid';
      });

      const incomeTransactions = dayTransactions.filter(t => t.type === 'income');
      const expenseTransactions = dayTransactions.filter(t => t.type === 'expense');

      const income = incomeTransactions.reduce((acc, t) => acc + t.amount, 0);
      const expense = expenseTransactions.reduce((acc, t) => acc + t.amount, 0);
      const dailyBalance = income - expense;
      runningBalance += dailyBalance;

      days.push({
        date: currentDayDate,
        income,
        expense,
        dailyBalance,
        accumulatedBalance: runningBalance,
        incomeTransactions,
        expenseTransactions
      });
    }

    const previousMonthDate = new Date(year, month, 0);

    return {
      initialBalance,
      previousMonthDate,
      days
    };
  }, [reconciliationData, currentDateReconciliation]);

  const totalAccountBalance = useMemo(() => {
    return reconciliationData
      .filter(t => t.status === 'paid')
      .reduce((acc, t) => acc + (t.type === 'income' ? t.amount : -t.amount), 0);
  }, [reconciliationData]);

  const handlePrevMonth = () => {
    setCurrentDateReconciliation(new Date(currentDateReconciliation.getFullYear(), currentDateReconciliation.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDateReconciliation(new Date(currentDateReconciliation.getFullYear(), currentDateReconciliation.getMonth() + 1, 1));
  };

  const filteredTransactions = useMemo(() => {
    let result = transactions.filter(t => {
      const matchesSearch =
        t.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.contact.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (t.service && t.service.toLowerCase().includes(searchTerm.toLowerCase())) ||
        t.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (t.invoiceNumber && t.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (t.orderService && t.orderService.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (t.financialInstitution && t.financialInstitution.toLowerCase().includes(searchTerm.toLowerCase()));

      if (showRecentlyAdded) return matchesSearch;
      if (showRecentlyPaid) return matchesSearch && t.status === 'paid';

      const matchesType = typeFilter === "all" || t.type === typeFilter;
      const matchesStatus = statusFilter === "all" || t.status === statusFilter;
      const dateToCheck = dateFilterType === 'competence' ? t.competenceDate : t.dueDate;
      const tDate = new Date(dateToCheck);

      // Formato YYYY-MM-DD local para comparação segura
      const y = tDate.getFullYear();
      const m = String(tDate.getMonth() + 1).padStart(2, '0');
      const r = String(tDate.getDate()).padStart(2, '0');
      const tDateStr = `${y}-${m}-${r}`;

      const matchesDate = (startDateFilter || endDateFilter)
        ? ((!startDateFilter || tDateStr >= startDateFilter) && (!endDateFilter || tDateStr <= endDateFilter))
        : (tDate.getFullYear().toString() === selectedYear && (selectedFilterMonth === "all" || tDate.getMonth().toString() === selectedFilterMonth));

      const matchesOS = osFilter === "all" || (t.orderService === osFilter);
      const matchesPaymentMethod = paymentMethodFilter === "all" || t.paymentMethod === paymentMethodFilter;

      if (showTodayOnly) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const dueDate = new Date(t.dueDate);
        dueDate.setHours(0, 0, 0, 0);
        const isToday = t.status === 'pending' && dueDate.getTime() === today.getTime();
        return matchesSearch && isToday;
      }

      if (showOverdueOnly) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const dueDate = new Date(t.dueDate);
        dueDate.setHours(0, 0, 0, 0);
        const isOverdue = t.status === 'pending' && dueDate < today;
        return matchesSearch && isOverdue;
      }

      return matchesSearch && matchesType && matchesStatus && matchesDate && matchesOS && matchesPaymentMethod;
    });

    if (showRecentlyAdded) return result.slice(0, 50);
    if (showRecentlyPaid) return result.sort((a,b) => new Date(b.paymentDate || b.dueDate).getTime() - new Date(a.paymentDate || a.dueDate).getTime()).slice(0, 50);
    return result;
  }, [transactions, searchTerm, typeFilter, statusFilter, selectedYear, selectedFilterMonth, dateFilterType, startDateFilter, endDateFilter, osFilter, paymentMethodFilter, showOverdueOnly, showTodayOnly, showRecentlyAdded, showRecentlyPaid]);

  const pendingAmountInRange = useMemo(() => {
    if (!startDateFilter && !endDateFilter) return 0;
    
    return transactions
      .filter(t => {
        if (t.type !== 'expense' || t.status !== 'pending') return false;
        const tDate = new Date(t.dueDate);
        const y = tDate.getFullYear();
        const m = String(tDate.getMonth() + 1).padStart(2, '0');
        const r = String(tDate.getDate()).padStart(2, '0');
        const tDateStr = `${y}-${m}-${r}`;
        
        const afterStart = !startDateFilter || tDateStr >= startDateFilter;
        const beforeEnd = !endDateFilter || tDateStr <= endDateFilter;
        return afterStart && beforeEnd;
      })
      .reduce((sum, t) => sum + t.amount, 0);
  }, [transactions, startDateFilter, endDateFilter]);

  const metrics = useMemo(() => {
    const income = filteredTransactions
      .filter(t => t.type === 'income')
      .reduce((acc, t) => acc + t.amount, 0);
    const expense = filteredTransactions
      .filter(t => t.type === 'expense')
      .reduce((acc, t) => acc + t.amount, 0);
    const balance = income - expense;
    return { income, expense, balance };
  }, [filteredTransactions]);

  const chartData = useMemo(() => {
    const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    return months.map((month, index) => {
      const monthlyTrans = transactions.filter(t => {
        const date = new Date(t.dueDate);
        return date.getMonth() === index && date.getFullYear() === parseInt(selectedYear);
      });

      const income = monthlyTrans
        .filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos')
        .reduce((acc, t) => acc + t.amount, 0);

      const expense = monthlyTrans
        .filter(t => t.type === 'expense' && t.category !== 'Transferência')
        .reduce((acc, t) => acc + t.amount, 0);

      return {
        name: month,
        Receitas: income,
        Despesas: expense,
        Saldo: income - expense
      };
    });
  }, [transactions, selectedYear]);

  const accumulatedData = useMemo(() => {
    const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    let currentBalance = 0;
    return months.map((month, index) => {
      const monthlyTrans = transactions.filter(t => {
        const date = new Date(t.dueDate);
        return date.getMonth() === index && date.getFullYear() === parseInt(selectedYear);
      });
      const income = monthlyTrans.filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').reduce((acc, t) => acc + t.amount, 0);
      const expense = monthlyTrans.filter(t => t.type === 'expense' && t.category !== 'Transferência').reduce((acc, t) => acc + t.amount, 0);
      const monthlyBalance = income - expense;
      currentBalance += monthlyBalance;

      return {
        name: month,
        Acumulado: currentBalance
      };
    });
  }, [transactions, selectedYear]);

  const dashboardChartData = useMemo(() => {
    const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    return months.map((month, index) => {
      const monthlyTrans = transactions.filter(t => {
        const date = new Date(t.dueDate);
        return date.getMonth() === index && date.getFullYear() === parseInt(selectedYear);
      });

      const accountsReceivable = monthlyTrans
        .filter(t => t.type === 'income' && t.status === 'pending')
        .reduce((acc, t) => acc + t.amount, 0);

      const accountsPayable = monthlyTrans
        .filter(t => t.type === 'expense' && t.status === 'pending')
        .reduce((acc, t) => acc + t.amount, 0);

      const income = monthlyTrans
        .filter(t => t.type === 'income')
        .reduce((acc, t) => acc + t.amount, 0);

      const expense = monthlyTrans
        .filter(t => t.type === 'expense')
        .reduce((acc, t) => acc + t.amount, 0);

      return {
        name: month,
        "A Receber": accountsReceivable,
        "A Pagar": accountsPayable,
        Saldo: income - expense
      };
    });
  }, [transactions, selectedYear]);

  const dreData = useMemo(() => {
    const year = parseInt(selectedDREYear);

    // Filtra transações pelo regime selecionado (Competência vs Caixa)
    const yearTransactions = transactions.filter(t => {
      const dateToCheck = dreRegime === 'competence'
        ? (t.competenceDate ? new Date(t.competenceDate) : new Date(t.dueDate))
        : (t.paymentDate ? new Date(t.paymentDate) : new Date(t.dueDate));

      return !isNaN(dateToCheck.getTime()) && (dateToCheck.getUTCFullYear() === year || dateToCheck.getFullYear() === year);
    });

    let grossRevenue = 0;
    let taxes = 0;
    let cpv = 0;
    let salesExpenses = 0;
    let operationalExpenses = 0;
    let personnelExpenses = 0;
    let machineryExpenses = 0;
    let financialExpenses = 0;
    let financialIncome = 0;

    yearTransactions.forEach(t => {
      const group = classifyTransactionForDRE(t);
      const amount = Number(t.amount) || 0;

      switch (group) {
        case 'receita_bruta':
          grossRevenue += amount;
          break;
        case 'receitas_financeiras':
          financialIncome += amount;
          break;
        case 'deducoes_impostos':
          taxes += amount;
          break;
        case 'custos_producao':
          cpv += amount;
          break;
        case 'despesas_vendas':
          salesExpenses += amount;
          break;
        case 'despesas_pessoal':
          personnelExpenses += amount;
          break;
        case 'despesas_maquinario':
          machineryExpenses += amount;
          break;
        case 'despesas_financeiras':
          financialExpenses += amount;
          break;
        case 'despesas_operacionais':
          operationalExpenses += amount;
          break;
        case 'transferencias':
        default:
          break;
      }
    });

    // Depreciação de Ativos/Patrimônio do ano analisado
    let totalDepreciation = 0;
    const monthlyDepreciation = Array(12).fill(0);

    assets.forEach(a => {
      const acqDate = new Date(a.acquisitionDate);
      const annualDepr = a.depreciationRate && a.depreciationRate > 0
        ? a.value * (a.depreciationRate / 100)
        : (a.usefulLife > 0 ? a.value / a.usefulLife : 0);
      const monthDepr = annualDepr / 12;

      for (let m = 0; m < 12; m++) {
        const endOfMonth = new Date(year, m + 1, 0);
        if (acqDate <= endOfMonth) {
          monthlyDepreciation[m] += monthDepr;
          totalDepreciation += monthDepr;
        }
      }
    });

    const netRevenue = grossRevenue - taxes;
    const grossProfit = netRevenue - cpv;
    const grossMargin = netRevenue > 0 ? (grossProfit / netRevenue) * 100 : 0;

    const totalOperatingExpenses = salesExpenses + operationalExpenses + personnelExpenses + machineryExpenses + totalDepreciation;
    const ebitda = grossProfit - (totalOperatingExpenses - totalDepreciation);
    const operatingProfit = grossProfit - totalOperatingExpenses;

    const netFinancialResult = financialIncome - financialExpenses;
    const netResult = operatingProfit + netFinancialResult;
    const netMargin = netRevenue > 0 ? (netResult / netRevenue) * 100 : 0;

    // Ponto de Equilíbrio Operacional (R$)
    const contributionMarginRatio = netRevenue > 0 ? grossProfit / netRevenue : 0;
    const breakEvenPoint = contributionMarginRatio > 0 ? (totalOperatingExpenses / contributionMarginRatio) : 0;

    return {
      grossRevenue,
      taxes,
      netRevenue,
      cpv,
      grossProfit,
      grossMargin,
      salesExpenses,
      operationalExpenses,
      personnelExpenses,
      machineryExpenses,
      depreciation: totalDepreciation,
      monthlyDepreciation,
      totalOperatingExpenses,
      ebitda,
      operatingProfit,
      financialExpenses,
      financialIncome,
      netFinancialResult,
      netResult,
      netMargin,
      breakEvenPoint,
      // Compatibilidade legada
      variableCosts: cpv,
      contributionMargin: grossProfit,
      fixedExpenses: totalOperatingExpenses + financialExpenses,
      dreRegime
    };
  }, [transactions, selectedDREYear, dreRegime, assets]);

  const detailedExpenses = useMemo(() => {
    const year = parseInt(selectedDREYear);

    const yearTransactions = transactions.filter(t => {
      const dateToCheck = dreRegime === 'competence'
        ? (t.competenceDate ? new Date(t.competenceDate) : new Date(t.dueDate))
        : (t.paymentDate ? new Date(t.paymentDate) : new Date(t.dueDate));

      return !isNaN(dateToCheck.getTime()) && (dateToCheck.getUTCFullYear() === year || dateToCheck.getFullYear() === year);
    });

    const netRevenueForAV = dreData.netRevenue || 1;

    // Agrupamento canônico oficial para eliminar duplicações e linhas vazias
    const groupsMap: Record<string, {
      category: string;
      groupKey: DREGroupKey;
      monthly: number[];
      total: number;
      type: 'income' | 'expense';
      order: number;
      subcategoriesMap: Record<string, {
        name: string;
        monthly: number[];
        total: number;
      }>;
    }> = {};

    yearTransactions.forEach(t => {
      const groupKey = classifyTransactionForDRE(t);
      if (groupKey === 'transferencias') return;

      const groupConfig = DRE_CANONICAL_GROUPS[groupKey];
      if (!groupConfig) return;

      if (!groupsMap[groupKey]) {
        groupsMap[groupKey] = {
          category: groupConfig.name,
          groupKey,
          monthly: Array(12).fill(0),
          total: 0,
          type: groupConfig.type,
          order: groupConfig.order,
          subcategoriesMap: {}
        };
      }

      const dateToCheck = dreRegime === 'competence'
        ? (t.competenceDate ? new Date(t.competenceDate) : new Date(t.dueDate))
        : (t.paymentDate ? new Date(t.paymentDate) : new Date(t.dueDate));
      
      const m = !isNaN(dateToCheck.getTime()) ? dateToCheck.getMonth() : 0;
      const amt = Number(t.amount || 0);

      const grp = groupsMap[groupKey];
      grp.monthly[m] += amt;
      grp.total += amt;

      const subName = standardizeDRESubcategory(groupConfig.name, t.subcategory);
      if (!grp.subcategoriesMap[subName]) {
        grp.subcategoriesMap[subName] = {
          name: subName,
          monthly: Array(12).fill(0),
          total: 0
        };
      }
      grp.subcategoriesMap[subName].monthly[m] += amt;
      grp.subcategoriesMap[subName].total += amt;
    });

    // Converter para lista ordenada, filtrando categorias e subcategorias sem movimentação (total === 0)
    const result = Object.values(groupsMap)
      .filter(g => g.total > 0)
      .sort((a, b) => a.order - b.order)
      .map(g => {
        const verticalAnalysis = netRevenueForAV > 0 ? (g.total / netRevenueForAV) * 100 : 0;
        const subcategories = Object.values(g.subcategoriesMap)
          .filter(s => s.total > 0)
          .sort((a, b) => b.total - a.total)
          .map(s => ({
            name: s.name,
            monthly: s.monthly,
            total: s.total,
            verticalAnalysis: netRevenueForAV > 0 ? (s.total / netRevenueForAV) * 100 : 0
          }));

        return {
          category: g.category,
          groupKey: g.groupKey,
          monthly: g.monthly,
          total: g.total,
          verticalAnalysis,
          subcategories,
          type: g.type
        };
      });

    // Adicionar linha de Depreciação de Ativos se houver
    if (dreData.depreciation > 0) {
      const depAV = netRevenueForAV > 0 ? (dreData.depreciation / netRevenueForAV) * 100 : 0;
      result.push({
        category: "Depreciação de Maquinário e Ativos",
        groupKey: 'despesas_maquinario' as DREGroupKey,
        monthly: dreData.monthlyDepreciation,
        total: dreData.depreciation,
        verticalAnalysis: depAV,
        subcategories: assets.map(a => {
          const annualDepr = a.depreciationRate && a.depreciationRate > 0
            ? a.value * (a.depreciationRate / 100)
            : (a.usefulLife > 0 ? a.value / a.usefulLife : 0);
          const mDepr = annualDepr / 12;
          const monthly = Array(12).fill(mDepr);
          return {
            name: a.name,
            monthly,
            total: annualDepr,
            verticalAnalysis: netRevenueForAV > 0 ? (annualDepr / netRevenueForAV) * 100 : 0
          };
        }).filter(a => a.total > 0),
        type: 'expense'
      });
    }

    return result;
  }, [transactions, selectedDREYear, dreRegime, dreData.netRevenue, dreData.depreciation, dreData.monthlyDepreciation, assets]);

  const currentSummary = useMemo(() => {
    const currentYear = parseInt(selectedYear);
    const matchesPeriodMonth = (m: number) => {
      if (selectedDashMonth === 'anual') return true;
      if (selectedDashMonth === 'q4') return m >= 9 && m <= 11;
      if (selectedDashMonth === 'h2') return m >= 6 && m <= 11;
      return m === Number(selectedDashMonth);
    };

    // Filtro por Período/Ano (Data de Movimentação de Caixa)
    const currentMonthTransactions = transactions.filter(t => {
      const date = new Date(t.paymentDate || t.dueDate);
      return date.getFullYear() === currentYear && matchesPeriodMonth(date.getMonth());
    });

    const entradaMes = currentMonthTransactions.filter(t => t.type === 'income' && t.status === 'paid' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').reduce((acc, t) => acc + t.amount, 0);
    const saidaMes = currentMonthTransactions.filter(t => t.type === 'expense' && t.status === 'paid' && t.category !== 'Transferência').reduce((acc, t) => acc + t.amount, 0);
    const saldoMes = entradaMes - saidaMes;

    const saldoAtual = transactions.filter(t => t.status === 'paid').reduce((acc, t) => acc + (t.type === 'income' ? t.amount : -t.amount), 0);

    // Faturamento (Competência)
    const receitaBrutaMes = transactions.filter(t => {
      const date = new Date(t.dueDate);
      return t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos' && date.getFullYear() === currentYear && matchesPeriodMonth(date.getMonth());
    }).reduce((acc, t) => acc + t.amount, 0);

    // Gastos Totais (Competência)
    const gastosMes = transactions.filter(t => {
      const date = new Date(t.dueDate);
      return t.type === 'expense' && t.category !== 'Transferência' && date.getFullYear() === currentYear && matchesPeriodMonth(date.getMonth());
    }).reduce((acc, t) => acc + t.amount, 0);

    const resultadoMes = receitaBrutaMes - gastosMes;

    const accountsPayable = currentMonthTransactions.filter(t => t.type === 'expense' && t.status === 'pending' && t.category !== 'Transferência').reduce((acc, t) => acc + t.amount, 0);
    const accountsReceivable = currentMonthTransactions.filter(t => t.type === 'income' && t.status === 'pending' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').reduce((acc, t) => acc + t.amount, 0);
    const projectedBalance = (entradaMes + accountsReceivable) - (saidaMes + accountsPayable);

    // Fluxo do Dia de Hoje
    const todayStr = new Date().toISOString().split('T')[0];
    const entradaHoje = transactions
      .filter(t => t.type === 'income' && t.status === 'paid' && t.category !== 'Transferência' && t.paymentDate && new Date(t.paymentDate).toISOString().split('T')[0] === todayStr)
      .reduce((acc, t) => acc + t.amount, 0);
    const saidaHoje = transactions
      .filter(t => (t.type === 'expense' && t.category !== 'Transferência') && ((t.status === 'paid' && t.paymentDate && new Date(t.paymentDate).toISOString().split('T')[0] === todayStr) || (t.status === 'pending' && t.dueDate && new Date(t.dueDate).toISOString().split('T')[0] === todayStr)))
      .reduce((acc, t) => acc + t.amount, 0);

    const expenseCategories = CATEGORIES.expense;

    return {
      entradaMes, saidaMes, saldoMes, saldoAtual, receitaBrutaMes, gastosMes, resultadoMes,
      accountsPayable, accountsReceivable, projectedBalance, entradaHoje, saidaHoje,
      inadimplenciaTotal: transactions.filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos' && t.status === 'pending' && new Date(t.dueDate) < new Date()).reduce((acc, t) => acc + t.amount, 0),
      ticketMedio: currentMonthTransactions.filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').length > 0 ? receitaBrutaMes / currentMonthTransactions.filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').length : 0,
      expensesByCategory: expenseCategories.map(cat => ({
        name: cat,
        value: currentMonthTransactions.filter(t => t.type === 'expense' && t.category === cat).reduce((acc, t) => acc + t.amount, 0)
      })).filter(item => item.value > 0).sort((a, b) => b.value - a.value)
    };
  }, [transactions, selectedDashMonth, selectedYear]);

  const previousSummary = useMemo(() => {
    const currentYear = parseInt(selectedYear);
    let prevYear = currentYear;
    let matchesPrevMonth = (_m: number) => true;

    if (selectedDashMonth === 'anual') {
      prevYear = currentYear - 1;
      matchesPrevMonth = () => true;
    } else if (selectedDashMonth === 'q4') {
      // 4º Tri (Out-Dez) compara com 3º Tri (Jul-Set) do mesmo ano
      prevYear = currentYear;
      matchesPrevMonth = (m: number) => m >= 6 && m <= 8;
    } else if (selectedDashMonth === 'h2') {
      // 2º Semestre (Jul-Dez) compara com 1º Semestre (Jan-Jun) do mesmo ano
      prevYear = currentYear;
      matchesPrevMonth = (m: number) => m >= 0 && m <= 5;
    } else {
      let prevMonth = Number(selectedDashMonth) - 1;
      if (prevMonth < 0) {
        prevMonth = 11;
        prevYear = currentYear - 1;
      }
      const targetPrev = prevMonth;
      matchesPrevMonth = (m: number) => m === targetPrev;
    }

    // Filtragem por Competência (DRE/Vendas)
    const prevTransactionsCompetence = transactions.filter(t => {
      const date = new Date(t.dueDate);
      return date.getFullYear() === prevYear && matchesPrevMonth(date.getMonth());
    });

    // Filtragem por Caixa (Pagamentos Realizados)
    const prevTransactionsCash = transactions.filter(t => {
      const date = new Date(t.paymentDate || t.dueDate);
      return date.getFullYear() === prevYear && matchesPrevMonth(date.getMonth());
    });

    const receitaBrutaMes = prevTransactionsCompetence.filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').reduce((acc, t) => acc + t.amount, 0);
    const gastosMes = prevTransactionsCompetence.filter(t => t.type === 'expense' && t.category !== 'Transferência').reduce((acc, t) => acc + t.amount, 0);
    const entradaMes = prevTransactionsCash.filter(t => t.type === 'income' && t.status === 'paid' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').reduce((acc, t) => acc + t.amount, 0);
    const saidaMes = prevTransactionsCash.filter(t => t.type === 'expense' && t.status === 'paid' && t.category !== 'Transferência').reduce((acc, t) => acc + t.amount, 0);

    return {
      receitaBrutaMes,
      gastosMes,
      resultadoMes: receitaBrutaMes - gastosMes,
      entradaMes,
      saidaMes,
      saldoMes: entradaMes - saidaMes,
      ticketMedio: prevTransactionsCompetence.filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').length > 0
        ? receitaBrutaMes / prevTransactionsCompetence.filter(t => t.type === 'income' && t.category !== 'Transferência' && t.category !== 'Empréstimos e Financiamentos').length
        : 0,
    };
  }, [transactions, selectedDashMonth, selectedYear]);

  const topClients = useMemo(() => {
    const currentYear = parseInt(selectedYear);
    const matchesPeriodMonth = (m: number) => {
      if (selectedDashMonth === 'anual') return true;
      if (selectedDashMonth === 'q4') return m >= 9 && m <= 11;
      if (selectedDashMonth === 'h2') return m >= 6 && m <= 11;
      return m === Number(selectedDashMonth);
    };

    const periodIncome = transactions.filter(t => {
      if (t.type !== 'income' || t.category === 'Transferência' || t.category === 'Empréstimos e Financiamentos') return false;
      const date = new Date(t.dueDate);
      return date.getFullYear() === currentYear && matchesPeriodMonth(date.getMonth());
    });

    const clientTotals: Record<string, number> = {};
    periodIncome.forEach(t => {
      const clientName = t.contact || 'Desconhecido';
      clientTotals[clientName] = (clientTotals[clientName] || 0) + t.amount;
    });

    return Object.entries(clientTotals)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5); // Top 5
  }, [transactions, selectedDashMonth, selectedYear]);

  const overdueTransactions = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return transactions.filter(t => {
      if (t.status !== 'pending') return false;
      const dueDate = new Date(t.dueDate);
      dueDate.setHours(0, 0, 0, 0);
      return dueDate < today;
    });
  }, [transactions]);

  const todayDueTransactions = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return transactions.filter(t => {
      if (t.status !== 'pending') return false;
      const dueDate = new Date(t.dueDate);
      dueDate.setHours(0, 0, 0, 0);
      return dueDate.getTime() === today.getTime();
    });
  }, [transactions]);

  const upcomingTransactions = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const nextWeek = new Date(); nextWeek.setDate(today.getDate() + 7); nextWeek.setHours(23, 59, 59, 999);
    return transactions.filter(t => {
      const dueDate = new Date(t.dueDate);
      return t.status === 'pending' && dueDate >= today && dueDate <= nextWeek;
    }).sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  }, [transactions]);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
  };

  const handlePrintReport = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error("Não foi possível abrir a janela de impressão. Verifique se o bloqueador de pop-ups está ativo.");
      return;
    }

    // Determine period label
    let periodLabel = "Todos os lançamentos";
    if (startDateFilter && endDateFilter) {
      periodLabel = `Período: ${startDateFilter.split('-').reverse().join('/')} a ${endDateFilter.split('-').reverse().join('/')}`;
    } else if (startDateFilter) {
      periodLabel = `Período: A partir de ${startDateFilter.split('-').reverse().join('/')}`;
    } else if (endDateFilter) {
      periodLabel = `Período: Até ${endDateFilter.split('-').reverse().join('/')}`;
    } else if (selectedFilterMonth !== "all") {
      const monthNames = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
      periodLabel = `Referência: ${monthNames[parseInt(selectedFilterMonth)]} de ${selectedYear}`;
    } else {
      periodLabel = `Referência: Ano de ${selectedYear}`;
    }

    // Determine date type label
    const dateTypeLabel = dateFilterType === "competence" ? "Data da Compra" : "Data do Vencimento/Pagamento";

    // Format currency helper inside the print document context
    const formatPrintCurrency = (val: number) => {
      return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);
    };

    let html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Relatório Financeiro - BJL Planejados</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            color: #333;
            margin: 20px;
            background: #fff;
          }
          .header {
            border-bottom: 2px solid #0f172a;
            padding-bottom: 15px;
            margin-bottom: 25px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
          }
          .header-info h1 {
            font-size: 22px;
            color: #0f172a;
            margin: 0 0 5px 0;
            text-transform: uppercase;
          }
          .header-info p {
            font-size: 13px;
            color: #64748b;
            margin: 0;
          }
          .header-logo {
            font-size: 20px;
            font-weight: 900;
            color: #ea580c;
            text-transform: uppercase;
            letter-spacing: 1px;
          }
          .summary-cards {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 15px;
            margin-bottom: 30px;
          }
          .card {
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 12px;
            background: #f8fafc;
          }
          .card-title {
            font-size: 10px;
            font-weight: bold;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #64748b;
            margin-bottom: 5px;
          }
          .card-value {
            font-size: 18px;
            font-weight: 800;
            color: #0f172a;
          }
          .card-value.income { color: #16a34a; }
          .card-value.expense { color: #dc2626; }
          .card-value.balance-pos { color: #16a34a; }
          .card-value.balance-neg { color: #dc2626; }
          
          .report-table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 30px;
          }
          .report-table th {
            text-align: left;
            font-size: 10px;
            font-weight: 800;
            text-transform: uppercase;
            color: #475569;
            padding: 10px 8px;
            background: #f1f5f9;
            border-bottom: 2px solid #cbd5e1;
          }
          .report-table td {
            font-size: 12px;
            padding: 10px 8px;
            border-bottom: 1px solid #e2e8f0;
            color: #334155;
          }
          .type-badge {
            display: inline-block;
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 9px;
            font-weight: 800;
            text-transform: uppercase;
          }
          .type-badge.income { background: #dcfce7; color: #166534; }
          .type-badge.expense { background: #fee2e2; color: #991b1b; }
          
          .status-badge {
            display: inline-block;
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 9px;
            font-weight: 800;
            text-transform: uppercase;
          }
          .status-badge.paid { background: #dcfce7; color: #15803d; }
          .status-badge.pending { background: #fef3c7; color: #b45309; }

          .value-cell {
            font-weight: 700;
            text-align: right;
          }
          .value-cell.income { color: #15803d; }
          .value-cell.expense { color: #b91c1c; }

          @media print {
            .no-print {
              display: none;
            }
            body {
              margin: 10px;
            }
          }
          .print-btn-container {
            text-align: right;
            margin-bottom: 20px;
          }
          .print-btn {
            background: #ea580c;
            color: white;
            border: none;
            padding: 10px 18px;
            font-size: 12px;
            font-weight: bold;
            border-radius: 6px;
            cursor: pointer;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            transition: background-color 0.2s;
          }
          .print-btn:hover {
            background: #c2410c;
          }
        </style>
      </head>
      <body>
        <div class="print-btn-container no-print">
          <button class="print-btn" onclick="window.print()">Imprimir PDF / Relatório</button>
        </div>
        <div class="header" style="background: linear-gradient(135deg, #090d16 0%, #111827 100%); color: white; padding: 18px 22px; border-radius: 10px; border-bottom: 3px solid #f59e0b; align-items: center;">
          <div style="display: flex; align-items: center; gap: 16px;">
            <img src="${window.location.origin}/logo-danfe-bjl.png" alt="BJL Planejados" style="height: 54px; width: auto; border-radius: 6px; border: 1px solid rgba(245, 158, 11, 0.4);" onerror="this.style.display='none'" />
            <div class="header-info">
              <div style="font-size: 9px; font-weight: 800; color: #f59e0b; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 2px;">BJL MOVEIS PLANEJADOS LTDA • CNPJ: 60.528.620/0001-20</div>
              <h1 style="color: white; font-size: 18px; margin: 0;">Relatório Executivo de Fluxo Financeiro</h1>
              <p style="color: #94a3b8; font-size: 11px; margin-top: 3px;">${periodLabel} &bull; Critério: ${dateTypeLabel} &bull; Total de ${filteredTransactions.length} lançamentos impressos</p>
            </div>
          </div>
          <div class="header-logo" style="color: #f59e0b; font-size: 13px; text-align: right;">
            <div>BJL.OS // FINTECH</div>
            <div style="font-size: 9px; color: #94a3b8; font-weight: 600; margin-top: 2px;">Relatório Completo Auditado</div>
          </div>
        </div>

        <div class="summary-cards">
          <div class="card">
            <div class="card-title">Total Receitas</div>
            <div class="card-value income">${formatPrintCurrency(metrics.income)}</div>
          </div>
          <div class="card">
            <div class="card-title">Total Despesas</div>
            <div class="card-value expense">${formatPrintCurrency(metrics.expense)}</div>
          </div>
          <div class="card">
            <div class="card-title">Saldo Líquido</div>
            <div class="card-value ${metrics.balance >= 0 ? 'balance-pos' : 'balance-neg'}">
              ${formatPrintCurrency(metrics.balance)}
            </div>
          </div>
        </div>

        <table class="report-table">
          <thead>
            <tr>
              <th style="width: 10%">Data</th>
              <th style="width: 25%">Descrição</th>
              <th style="width: 15%">Cliente/Fornecedor</th>
              <th style="width: 18%">Categoria</th>
              <th style="width: 10%">Forma</th>
              <th style="width: 10%">Status</th>
              <th style="width: 12%; text-align: right;">Valor</th>
            </tr>
          </thead>
          <tbody>
    `;

    if (filteredTransactions.length === 0) {
      html += `
        <tr>
          <td colspan="7" style="text-align: center; color: #94a3b8; font-style: italic;">
            Nenhum lançamento encontrado para os filtros ativos.
          </td>
        </tr>
      `;
    } else {
      // Sort transactions chronologically
      const sortedTransactions = [...filteredTransactions].sort((a, b) => {
        const dateA = dateFilterType === "competence" ? a.competenceDate : a.dueDate;
        const dateB = dateFilterType === "competence" ? b.competenceDate : b.dueDate;
        return new Date(dateA).getTime() - new Date(dateB).getTime();
      });

      sortedTransactions.forEach(t => {
        const dateToCheck = dateFilterType === "competence" ? t.competenceDate : t.dueDate;
        const dateObj = new Date(dateToCheck);
        const day = String(dateObj.getDate()).padStart(2, '0');
        const month = String(dateObj.getMonth() + 1).padStart(2, '0');
        const year = dateObj.getFullYear();
        const formattedDate = `${day}/${month}/${year}`;

        const statusBadge = t.status === "paid" ? "Pago" : "Pendente";

        html += `
          <tr>
            <td>${formattedDate}</td>
            <td style="font-weight: 600;">${t.description}</td>
            <td>${t.contact || "-"}</td>
            <td>${t.category}${t.subcategory ? ` &rsaquo; ${t.subcategory}` : ""}</td>
            <td>${t.paymentMethod || "-"}</td>
            <td>
              <span class="status-badge ${t.status}">${statusBadge}</span>
            </td>
            <td class="value-cell ${t.type}">
              ${t.type === "expense" ? "-" : ""}${formatPrintCurrency(t.amount)}
            </td>
          </tr>
        `;
      });
    }

    html += `
          </tbody>
        </table>
        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
            }, 500);
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
  };

  // Handlers (Simplified and redirected to the same state/Supabase logic)
  const [dialogInitialCardSale, setDialogInitialCardSale] = useState(false);
  const handleNewTransaction = () => { setEditingTransaction(null); setDialogInitialCardSale(false); setDialogInitialType("expense"); setIsDialogOpen(true); };
  const handleNewCardSale = () => { setEditingTransaction(null); setDialogInitialCardSale(true); setDialogInitialType("income"); setIsDialogOpen(true); };
  const handleNewTransfer = () => { setEditingTransaction(null); setDialogInitialCardSale(false); setDialogInitialType("transfer"); setIsDialogOpen(true); };
  const handleEditTransaction = (transaction: Transaction) => { setEditingTransaction(transaction); setDialogInitialCardSale(false); setIsDialogOpen(true); setActiveTab("lancamentos"); };
  const handleDeleteTransaction = async (id: string) => {
    if (!window.confirm("Tem certeza que deseja excluir esta transação?")) return;
    try {
      await supabase.from('transaction_allocations').delete().eq('transaction_id', id);
      const { error } = await supabase.from('transactions').delete().eq('id', id);
      if (error) throw error;
      setTransactions(transactions.filter(t => t.id !== id));
      setTransactionAllocations(prev => prev.filter(a => a.transaction_id !== id));
      toast.success("Lançamento removido!");
    } catch (error) { toast.error("Erro ao remover lançamento."); }
  };

  const handleSubmit = async (data: Omit<Transaction, "id"> | Omit<Transaction, "id">[]) => {
    try {
      const dataArray = Array.isArray(data) ? data : [data];
      const transactionsToInsert = dataArray.map(item => ({
        description: item.description, amount: item.amount, type: item.type,
        category: item.category, subcategory: item.subcategory, service: item.service,
        contact: item.contact, financial_institution: item.financialInstitution,
        payment_method: item.paymentMethod,
        competence_date: item.competenceDate && !isNaN(item.competenceDate.getTime()) ? item.competenceDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
        due_date: item.dueDate && !isNaN(item.dueDate.getTime()) ? item.dueDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
        payment_date: item.paymentDate && !isNaN(item.paymentDate.getTime()) ? item.paymentDate.toISOString().split('T')[0] : null,
        status: item.status, invoice_number: item.invoiceNumber, order_service: item.orderService, boleto_url: item.boletoUrl
      }));
      const { data: insertedData, error } = await supabase.from('transactions').insert(transactionsToInsert).select();
      if (error) throw error;
      if (insertedData) {
        // Handle cost splits
        for (let i = 0; i < dataArray.length; i++) {
          const item = dataArray[i];
          const insertedRow = insertedData.find(r => r.description === item.description) || insertedData[i];
          if (!insertedRow) continue;
          const validSplits = (item.costSplits || []).filter(s => s.client && s.client.trim() !== "" && Number(s.amount) > 0);
          if (validSplits.length > 0) {
            const splitsToInsert = validSplits.map(split => ({
              transaction_id: insertedRow.id,
              client_name: split.client.trim(),
              amount: Number(split.amount),
              description: (split.description || "").trim()
            }));
            const { error: splitError } = await supabase.from('transaction_allocations').insert(splitsToInsert);
            if (splitError) console.error("Error inserting cost splits:", splitError);
          }
        }

        const newTrans: Transaction[] = insertedData.map((t, i) => ({
          id: t.id, description: t.description, amount: Number(t.amount), type: t.type as any,
          category: t.category, subcategory: t.subcategory, service: t.service, contact: t.contact,
          financialInstitution: t.financial_institution, paymentMethod: t.payment_method,
          competenceDate: new Date(t.competence_date + 'T12:00:00'), dueDate: new Date(t.due_date + 'T12:00:00'),
          paymentDate: t.payment_date ? new Date(t.payment_date + 'T12:00:00') : undefined,
          status: t.status as any, invoiceNumber: t.invoice_number, orderService: t.order_service, boletoUrl: t.boleto_url,
          costSplits: dataArray[i].costSplits
        }));
        setTransactions(prev => [...newTrans, ...prev]);
        fetchTransactionAllocations();
      }
      toast.success("Lançamento registrado!");
    } catch (error) { toast.error("Erro ao registrar lançamento."); }
  };

  const handleUpdate = async (id: string, updates: Partial<Transaction>, applyToAllInstallments = true) => {
    try {
      const updateData: any = {};
      if (updates.description !== undefined) updateData.description = updates.description;
      if (updates.amount !== undefined) updateData.amount = updates.amount;
      if (updates.type !== undefined) updateData.type = updates.type;
      if (updates.category !== undefined) updateData.category = updates.category;
      if (updates.subcategory !== undefined) updateData.subcategory = updates.subcategory;
      if (updates.contact !== undefined) updateData.contact = updates.contact;
      if (updates.status !== undefined) updateData.status = updates.status;
      
      // Parse dates robustly handling both string representations and Date objects
      const safeFormatDate = (dateVal: any): string | null => {
        if (dateVal === null || dateVal === undefined || dateVal === '') return null;
        const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
        return d && !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : null;
      };

      if (updates.competenceDate !== undefined) {
        const formatted = safeFormatDate(updates.competenceDate);
        if (formatted !== null) {
          updateData.competence_date = formatted;
        }
      }
      if (updates.dueDate !== undefined) {
        const formatted = safeFormatDate(updates.dueDate);
        if (formatted !== null) {
          updateData.due_date = formatted;
        }
      }
      if (updates.paymentDate !== undefined) {
        updateData.payment_date = safeFormatDate(updates.paymentDate);
      }
      
      if (updates.financialInstitution !== undefined) updateData.financial_institution = updates.financialInstitution;
      if (updates.paymentMethod !== undefined) updateData.payment_method = updates.paymentMethod;
      if (updates.invoiceNumber !== undefined) updateData.invoice_number = updates.invoiceNumber;
      if (updates.orderService !== undefined) updateData.order_service = updates.orderService;
      if (updates.service !== undefined) updateData.service = updates.service;
      if (updates.boletoUrl !== undefined) updateData.boleto_url = updates.boletoUrl;

      const { error } = await supabase.from('transactions').update(updateData).eq('id', id);
      if (error) throw error;

      // Detect sibling installments if this transaction is part of an installment series
      const targetTx = transactions.find(t => t.id === id);
      let siblings: Transaction[] = [];
      if (targetTx && applyToAllInstallments) {
        const instMatch = targetTx.description.match(/^(.*?)\s*\((\d+)\/(\d+)\)\s*$/) ||
                          targetTx.description.match(/(?:parcela\s+(\d+)\/(\d+));?\s*(.*)/i);
        const baseTitle = (instMatch ? (instMatch[1] || instMatch[3] || '') : '').trim();

        siblings = transactions.filter(t => {
          if (t.id === id) return false;
          if (t.type !== targetTx.type) return false;

          // 1. If invoiceNumber matches and is not empty
          if (targetTx.invoiceNumber && t.invoiceNumber && t.invoiceNumber.trim() !== '' && t.invoiceNumber === targetTx.invoiceNumber) {
            return true;
          }

          // 2. Base title match with installment pattern
          if (baseTitle) {
            const tMatch = t.description.match(/^(.*?)\s*\((\d+)\/(\d+)\)\s*$/) ||
                           t.description.match(/(?:parcela\s+(\d+)\/(\d+));?\s*(.*)/i);
            const tBaseTitle = (tMatch ? (tMatch[1] || tMatch[3] || '') : '').trim();
            if (tBaseTitle && tBaseTitle.toLowerCase() === baseTitle.toLowerCase()) {
              return true;
            }
          }

          return false;
        });
      }

      const siblingSplitsByTxId = new Map<string, Array<{ client: string; amount: number; description: string }>>();

      if (updates.costSplits !== undefined) {
        try {
          const targetIds = [id, ...(applyToAllInstallments ? siblings.map(s => s.id) : [])];
          const validSplits = (updates.costSplits || []).filter(s => s.client && s.client.trim() !== "" && Number(s.amount) > 0);
          const baseSplitSum = validSplits.reduce((sum, s) => sum + Number(s.amount), 0);
          const explicitlyClearedSplits = Array.isArray(updates.costSplits) && updates.costSplits.length === 0;

          const splitsToInsert: any[] = [];
          if (validSplits.length > 0 && baseSplitSum > 0) {
            for (const targetId of targetIds) {
              const txObj = targetId === id ? { ...targetTx, ...updates } : siblings.find(s => s.id === targetId);
              const txAmt = Number(txObj?.amount ?? baseSplitSum);
              const parcelMatch = (txObj?.description || "").match(/\((\d+)\/(\d+)\)\s*$/) ||
                                  (txObj?.description || "").match(/parcela\s+(\d+)\/(\d+)/i);

              let runningSum = 0;
              const computedForTx: Array<{ client: string; amount: number; description: string }> = [];

              validSplits.forEach((split, idx) => {
                const isLast = idx === validSplits.length - 1;
                const scaledAmt = Math.abs(txAmt - baseSplitSum) < 0.005
                  ? Number(Number(split.amount).toFixed(2))
                  : isLast
                    ? Number(Math.max(0, txAmt - runningSum).toFixed(2))
                    : Number(((Number(split.amount) / baseSplitSum) * txAmt).toFixed(2));
                runningSum = Number((runningSum + scaledAmt).toFixed(2));

                let splitDesc = (split.description || "").trim();
                if (parcelMatch && /\[Parc\.\s*\d+\/\d+\]/i.test(splitDesc)) {
                  splitDesc = splitDesc.replace(/\[Parc\.\s*\d+\/\d+\]/i, `[Parc. ${parcelMatch[1]}/${parcelMatch[2]}]`);
                }

                computedForTx.push({
                  client: split.client.trim(),
                  amount: scaledAmt,
                  description: splitDesc
                });

                splitsToInsert.push({
                  transaction_id: targetId,
                  client_name: split.client.trim(),
                  amount: scaledAmt,
                  description: splitDesc
                });
              });

              siblingSplitsByTxId.set(targetId, computedForTx);
            }
          }

          if (splitsToInsert.length > 0 || explicitlyClearedSplits) {
            const { error: deleteError } = await supabase
              .from('transaction_allocations')
              .delete()
              .in('transaction_id', targetIds);
            if (deleteError) {
              console.error("Erro ao deletar rateios:", deleteError);
            }
          }

          if (splitsToInsert.length > 0) {
            const { error: splitError } = await supabase.from('transaction_allocations').insert(splitsToInsert);
            if (splitError) console.error("Erro ao inserir rateios:", splitError);
          }
        } catch (splitErr) {
          console.error("Erro geral no processamento de rateios (pode ser que a tabela transaction_allocations não exista):", splitErr);
        }
      }

      const siblingIds = new Set(siblings.map(s => s.id));
      setTransactions(transactions.map(t => {
        if (t.id === id) {
          return {
            ...t,
            ...updates,
            costSplits: updates.costSplits !== undefined
              ? (siblingSplitsByTxId.get(id) || [])
              : t.costSplits
          };
        }
        if (updates.costSplits !== undefined && applyToAllInstallments && siblingIds.has(t.id)) {
          return { ...t, costSplits: siblingSplitsByTxId.get(t.id) || [] };
        }
        return t;
      }));
      if (updates.costSplits !== undefined) {
        fetchTransactionAllocations();
      }
      if (siblings.length > 0 && applyToAllInstallments) {
        toast.success(`Lançamento e todas as ${siblings.length + 1} parcelas no boleto atualizados com sucesso!`);
      } else {
        toast.success("Lançamento atualizado!");
      }
    } catch (error) {
      console.error("Erro ao atualizar lançamento:", error);
      toast.error("Erro ao atualizar lançamento.");
    }
  };

  const handleNewAsset = () => { setEditingAsset(null); setIsAssetDialogOpen(true); };
  const handleAssetSubmit = async (data: Omit<Asset, "id">) => {
    try {
      const newAsset = { name: data.name, acquisition_date: data.acquisitionDate.toISOString().split('T')[0], value: data.value, useful_life: data.usefulLife };
      const { data: insertedData, error } = await supabase.from('assets').insert([newAsset]).select().single();
      if (error) throw error;
      setAssets([...assets, { ...data, id: insertedData.id }]);
      toast.success("Patrimônio adicionado!");
    } catch (error) { toast.error("Erro ao adicionar patrimônio."); }
  };

  const handleNewServiceExpense = () => { setEditingServiceExpense(null); setIsServiceExpenseDialogOpen(true); };
  const handleEditServiceExpense = (expense: ServiceExpense) => { setEditingServiceExpense(expense); setIsServiceExpenseDialogOpen(true); };
  const handleUpdateServiceExpense = async (id: string, updates: Partial<ServiceExpense>) => {
    try {
      if (id.startsWith('os-')) {
        const { data: insertedData, error } = await supabase.from('service_expenses').insert([{
          client_name: updates.clientName, environment: updates.environment, service_value: updates.serviceValue, spent_value: updates.spentValue, items: updates.items
        }]).select().single();
        if (error) throw error;
        setServiceExpenses([{ ...updates, id: insertedData.id, createdAt: new Date() } as ServiceExpense, ...serviceExpenses]);
        toast.success("Gasto adicionado!");
        return;
      }

      console.log('Iniciando atualização de gasto:', id, updates);

      const updateData: any = {
        client_name: updates.clientName,
        environment: updates.environment,
        service_value: updates.serviceValue,
        spent_value: updates.spentValue,
        items: updates.items
      };

      const { error } = await supabase.from('service_expenses').update(updateData).eq('id', id);

      if (error) {
        console.error('Supabase update error:', error);
        throw error;
      }

      setServiceExpenses(prev => prev.map(e => e.id === id ? { ...e, ...updates } : e));
      toast.success("Gasto atualizado com sucesso!");
    } catch (error) {
      console.error('Erro na função handleUpdateServiceExpense:', error);
      toast.error("Erro ao atualizar gasto. Verifique sua conexão.");
    }
  };

  const handleServiceExpenseSubmit = async (data: Omit<ServiceExpense, "id" | "createdAt">) => {
    try {
      const { data: insertedData, error } = await supabase.from('service_expenses').insert([{
        client_name: data.clientName, environment: data.environment, service_value: data.serviceValue, spent_value: data.spentValue, items: data.items
      }]).select().single();
      if (error) throw error;
      setServiceExpenses([{ ...data, id: insertedData.id, createdAt: new Date() }, ...serviceExpenses]);
      toast.success("Gasto adicionado!");
    } catch (error) { toast.error("Erro ao adicionar gasto."); }
  };

  const handleDeleteServiceExpense = async (id: string) => {
    if (!window.confirm("Tem certeza que deseja apagar esta Ordem de Serviço / Projeto?")) return;
    try {
      if (id.startsWith('os-')) {
        const osId = id.replace('os-', '');
        await supabase.from('service_order_labor_logs').delete().eq('service_order_id', osId);
        await supabase.from('tasks').delete().eq('service_order_id', osId);
        const { error } = await supabase.from('service_orders').delete().eq('id', osId);
        if (error) throw error;
        setServiceOrders(prev => prev.filter(o => o.id !== osId));
        toast.success("Ordem de Serviço apagada com sucesso!");
        return;
      }
      await supabase.from('service_expenses').delete().eq('id', id);
      setServiceExpenses(serviceExpenses.filter(e => e.id !== id));
      toast.success("Gasto removido!");
    } catch (error) { toast.error("Erro ao remover Ordem de Serviço."); }
  };


  return (
    <div className={cn(
      "space-y-5 sm:space-y-8 transition-all duration-1000 min-h-screen p-0 sm:p-2 animate-in fade-in",
      activeTab === 'conciliacao' && (selectedAccount === 'itau' || selectedAccount === 'banco_itau') ? "bg-blue-950/15" : 
      activeTab === 'conciliacao' && selectedAccount === 'nubank' ? "bg-purple-950/10" : 
      activeTab === 'conciliacao' && selectedAccount === 'dinheiro' ? "bg-emerald-950/10" :
      activeTab === 'conciliacao' && selectedAccount === 'recarga_pay' ? "bg-orange-950/10" : ""
    )}>
      <ModuleHeader
        badge="FIN.ENGINE // BANCO & DRE"
        statusLabel={`${transactions.length} Lançamentos Sincronizados`}
        title="Cockpit"
        highlight="Financeiro & DRE"
        subtitle="Tesouraria, fluxo de caixa, conciliação bancária, DRE real e controle de recebimentos por Ordem de Serviço."
        art={<AnimatedBankBuilding size="md" className="w-20 h-16" />}
        actions={
          <>
            <Button
              variant="ghost"
              className="col-span-2 sm:col-span-1 h-11 px-4 sm:px-5 rounded-2xl bg-gradient-to-r from-emerald-500/25 to-teal-500/15 border border-emerald-500/45 text-emerald-300 hover:bg-emerald-500 hover:text-black transition-all group w-full sm:w-auto shadow-[0_0_20px_rgba(16,185,129,0.2)]"
              onClick={() => window.dispatchEvent(new CustomEvent("open-bjl-quick-launch"))}
            >
              <Zap className="mr-2 h-4 w-4 text-emerald-400 group-hover:text-black transition-colors fill-emerald-400/30 shrink-0" />
              <span className="font-display font-black text-xs uppercase tracking-wider truncate">Lançamento Rápido IA</span>
            </Button>
            <Button
              variant="ghost"
              className="h-10 sm:h-11 px-3 sm:px-5 rounded-2xl bg-gradient-to-r from-amber-500/20 to-amber-600/10 border border-amber-500/40 text-amber-300 hover:bg-amber-500 hover:text-black transition-all group w-full sm:w-auto shadow-[0_0_20px_rgba(245,158,11,0.15)]"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent("open-bjl-partner-ai", {
                    detail: {
                      prompt: "Sócio, faça um raio-x completo do nosso financeiro deste mês: quanto entrou, quanto saiu, qual nosso saldo e quais contas vencem nos próximos 7 dias?",
                    },
                  })
                );
              }}
            >
              <Sparkles className="mr-1.5 sm:mr-2 h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-400 group-hover:text-black transition-colors shrink-0" />
              <span className="font-display font-black text-[10px] sm:text-xs uppercase tracking-wider truncate">Sócio IA</span>
            </Button>
            <Button
              variant="ghost"
              className="h-10 sm:h-11 px-3 sm:px-5 rounded-2xl executive-card border-metallic hover:bg-amber-500/15 hover:text-amber-300 transition-all group overflow-hidden relative w-full sm:w-auto border-amber-500/30 text-amber-300"
              onClick={() => window.dispatchEvent(new CustomEvent("open-bjl-xml-import"))}
            >
              <Upload className="mr-1.5 sm:mr-2 h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
              <span className="font-display font-bold text-[10px] sm:text-xs uppercase tracking-wider truncate">XML (NF-e)</span>
            </Button>
            <Button
              variant="ghost"
              className="h-10 sm:h-11 px-3 sm:px-5 rounded-2xl executive-card border-metallic hover:bg-amber-500/20 hover:text-amber-200 transition-all group overflow-hidden relative w-full sm:w-auto border-amber-500/40 text-amber-300"
              onClick={handleNewCardSale}
              title="Lançar venda no cartão pelo valor total bruto já descontando a taxa da maquininha"
            >
              <CreditCard className="mr-1.5 sm:mr-2 h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
              <span className="font-display font-black text-[10px] sm:text-xs uppercase tracking-wider truncate">Venda Cartão</span>
            </Button>
            <Button
              variant="ghost"
              className="h-10 sm:h-11 px-3 sm:px-6 rounded-2xl executive-card border-metallic hover:bg-primary/10 hover:text-primary transition-all group overflow-hidden relative w-full sm:w-auto"
              onClick={handleNewTransaction}
            >
              <Plus className="mr-1.5 sm:mr-2.5 h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary group-hover:scale-125 transition-transform shrink-0" />
              <span className="font-display font-bold text-[10px] sm:text-xs uppercase tracking-wider truncate">Novo Manual</span>
            </Button>
            <Button
              variant="ghost"
              className="h-10 sm:h-11 px-3 sm:px-6 rounded-2xl executive-card border-metallic hover:bg-emerald-500/10 hover:text-emerald-400 transition-all group overflow-hidden relative w-full sm:w-auto"
              onClick={handleNewTransfer}
            >
              <TrendingUp className="mr-1.5 sm:mr-2.5 h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-400 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
              <span className="font-display font-bold text-[10px] sm:text-xs uppercase tracking-wider truncate">Transferência</span>
            </Button>
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-6">
        <div className="overflow-x-auto webkit-overflow-scrolling-touch hide-scrollbar pb-1 max-w-full">
          <TabsList className={cn(
            "h-12 w-max min-w-full lg:min-w-0 p-1.5 glass-panel-pro rounded-2xl shadow-xl transition-colors duration-300 gap-1",
            activeTab === 'conciliacao' && (selectedAccount === 'itau' || selectedAccount === 'banco_itau') ? "border-blue-500/40" :
            activeTab === 'conciliacao' && selectedAccount === 'nubank' ? "border-purple-500/40" :
            activeTab === 'conciliacao' && selectedAccount === 'dinheiro' ? "border-emerald-500/40" :
            activeTab === 'conciliacao' && selectedAccount === 'recarga_pay' ? "border-orange-500/40" : ""
          )}>
            <TabsTrigger value="dashboard" className="rounded-xl px-4 sm:px-5 h-full data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all duration-200">
              <TrendingUp className="mr-2 h-3.5 w-3.5" />
              <span className="font-black text-[10px] uppercase tracking-widest">Dashboard</span>
            </TabsTrigger>
            <TabsTrigger value="lancamentos" className="rounded-xl px-4 sm:px-5 h-full data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all duration-200">
              <DollarSign className="mr-2 h-3.5 w-3.5" />
              <span className="font-black text-[10px] uppercase tracking-widest">Lançamentos</span>
            </TabsTrigger>
            <TabsTrigger value="dre" className="rounded-xl px-4 sm:px-5 h-full data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all duration-200">
              <Receipt className="mr-2 h-3.5 w-3.5" />
              <span className="font-black text-[10px] uppercase tracking-widest">DRE</span>
            </TabsTrigger>
            <TabsTrigger value="gastos_servicos" className="rounded-xl px-4 sm:px-5 h-full data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all duration-200">
              <Users className="mr-2 h-3.5 w-3.5" />
              <span className="font-black text-[10px] uppercase tracking-widest">Serviços</span>
            </TabsTrigger>
            <TabsTrigger value="conciliacao" className={cn(
              "rounded-xl px-4 sm:px-5 h-full transition-all duration-200",
              activeTab === 'conciliacao' && (selectedAccount === 'itau' || selectedAccount === 'banco_itau') ? "data-[state=active]:bg-[#00246B] data-[state=active]:text-white" :
              activeTab === 'conciliacao' && selectedAccount === 'nubank' ? "data-[state=active]:bg-purple-600 data-[state=active]:text-white" :
              activeTab === 'conciliacao' && selectedAccount === 'dinheiro' ? "data-[state=active]:bg-emerald-600 data-[state=active]:text-white" :
              activeTab === 'conciliacao' && selectedAccount === 'recarga_pay' ? "data-[state=active]:bg-orange-600 data-[state=active]:text-white" :
              "data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            )}>
              <AlertTriangle className="mr-2 h-3.5 w-3.5" />
              <span className="font-black text-[10px] uppercase tracking-widest">Conciliação</span>
            </TabsTrigger>
            <TabsTrigger value="notas_fiscais" className="rounded-xl px-4 sm:px-5 h-full data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all duration-200">
              <Receipt className="mr-2 h-3.5 w-3.5" />
              <span className="font-black text-[10px] uppercase tracking-widest">Notas</span>
            </TabsTrigger>
            <TabsTrigger value="patrimonio" className="rounded-xl px-4 sm:px-5 h-full data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all duration-200">
              <Package className="mr-2 h-3.5 w-3.5" />
              <span className="font-black text-[10px] uppercase tracking-widest">Ativos</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="dashboard">
          <DashboardTab
            selectedYear={selectedYear}
            setSelectedYear={setSelectedYear}
            selectedDashMonth={selectedDashMonth}
            setSelectedDashMonth={setSelectedDashMonth}
            currentSummary={currentSummary}
            previousSummary={previousSummary}
            topClients={topClients}
            overdueTransactions={overdueTransactions}
            upcomingTransactions={upcomingTransactions}
            chartData={chartData}
            dashboardChartData={dashboardChartData}
            accumulatedData={accumulatedData}
            formatCurrency={formatCurrency}
            handleEditTransaction={handleEditTransaction}
            transactions={transactions}
            sales={sales}
          />
        </TabsContent>

        <TabsContent value="lancamentos" className="space-y-4">
          {/* Unified Executive Command Bar */}
          <Card className="executive-card border-metallic shadow-2xl rounded-2xl overflow-hidden">
            <CardContent className="p-4 sm:p-5 space-y-4">
              {/* Row 1: Smart Filters */}
              <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-9 gap-3">
                <div className="md:col-span-2 lg:col-span-2">
                  <label className="text-[9px] font-black uppercase tracking-widest mb-1.5 block text-muted-foreground/80">Busca Rápida</label>
                  <div className="relative group">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground group-focus-within:text-primary transition-colors" />
                    <Input placeholder="Descrição, OS, Cliente..." className="pl-9 h-9 rounded-xl bg-white/[0.03] border-white/[0.08] text-xs" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
                  </div>
                </div>
                <div className="md:col-span-2 lg:col-span-2">
                  <label className="text-[9px] font-black uppercase tracking-widest mb-1.5 block text-muted-foreground/80">Período Vencimento</label>
                  <div className="flex gap-1 items-center">
                    <div className="relative flex-1">
                      <Input
                        type="date"
                        className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] text-xs pr-6"
                        value={startDateFilter}
                        onChange={(e) => setStartDateFilter(e.target.value)}
                        placeholder="Início"
                      />
                      {startDateFilter && (
                        <button
                          onClick={() => setStartDateFilter("")}
                          className="absolute right-1.5 top-2.5 text-muted-foreground hover:text-foreground text-[10px] font-bold"
                          title="Limpar início"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <span className="text-muted-foreground text-xs font-bold">à</span>
                    <div className="relative flex-1">
                      <Input
                        type="date"
                        className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] text-xs pr-6"
                        value={endDateFilter}
                        onChange={(e) => setEndDateFilter(e.target.value)}
                        placeholder="Fim"
                      />
                      {endDateFilter && (
                        <button
                          onClick={() => setEndDateFilter("")}
                          className="absolute right-1.5 top-2.5 text-muted-foreground hover:text-foreground text-[10px] font-bold"
                          title="Limpar fim"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div>
                  <label className="text-[9px] font-black uppercase tracking-widest mb-1.5 block text-muted-foreground/80">Referência</label>
                  <div className="flex gap-1">
                    <Select value={selectedYear} onValueChange={setSelectedYear}>
                      <SelectTrigger className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] text-[10px] font-bold w-[72px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="2024">2024</SelectItem>
                        <SelectItem value="2025">2025</SelectItem>
                        <SelectItem value="2026">2026</SelectItem>
                        <SelectItem value="2027">2027</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select value={selectedFilterMonth} onValueChange={setSelectedFilterMonth}>
                      <SelectTrigger className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] flex-1 text-[10px] font-bold uppercase">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">TODOS</SelectItem>
                        {["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"].map((month, idx) => (
                          <SelectItem key={idx} value={idx.toString()}>{month.toUpperCase()}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <label className="text-[9px] font-black uppercase tracking-widest mb-1.5 block text-muted-foreground/80">Tipo Data</label>
                  <Select value={dateFilterType} onValueChange={(v: any) => setDateFilterType(v)}>
                    <SelectTrigger className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="competence">Data da Compra</SelectItem>
                      <SelectItem value="due">Data do Pagamento</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-[9px] font-black uppercase tracking-widest mb-1.5 block text-muted-foreground/80">Fluxo</label>
                  <Select value={typeFilter} onValueChange={(v: any) => setTypeFilter(v)}>
                    <SelectTrigger className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">Todos</SelectItem><SelectItem value="income">Receitas</SelectItem><SelectItem value="expense">Despesas</SelectItem></SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-[9px] font-black uppercase tracking-widest mb-1.5 block text-muted-foreground/80">Status</label>
                  <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                    <SelectTrigger className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">Todos</SelectItem><SelectItem value="paid">Pagos</SelectItem><SelectItem value="pending">Pendentes</SelectItem></SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-[9px] font-black uppercase tracking-widest mb-1.5 block text-muted-foreground/80">Forma</label>
                  <Select value={paymentMethodFilter} onValueChange={(v: any) => setPaymentMethodFilter(v)}>
                    <SelectTrigger className="rounded-xl h-9 bg-white/[0.03] border-white/[0.08] text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todas</SelectItem>
                      {PAYMENT_METHODS.map(method => (
                        <SelectItem key={method} value={method}>{method}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Row 2: Live Financial KPIs + Quick Filter Pills + Primary Actions */}
              <div className="pt-3 border-t border-white/[0.06] flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
                <div className="flex flex-wrap items-center gap-3 sm:gap-5 bg-white/[0.02] px-4 py-2 rounded-xl border border-white/[0.06]">
                  <div className="flex flex-col">
                    <span className="text-[8px] font-black uppercase tracking-widest text-emerald-400">Total Receitas</span>
                    <span className="text-base font-black tabular-nums text-emerald-400">{formatCurrency(metrics.income)}</span>
                  </div>
                  <div className="w-px h-7 bg-white/10" />
                  <div className="flex flex-col">
                    <span className="text-[8px] font-black uppercase tracking-widest text-rose-400">Total Despesas</span>
                    <span className="text-base font-black tabular-nums text-rose-400">{formatCurrency(metrics.expense)}</span>
                  </div>
                  <div className="w-px h-7 bg-white/10" />
                  <div className="flex flex-col">
                    <span className="text-[8px] font-black uppercase tracking-widest text-amber-400">Saldo do Filtro</span>
                    <span className={cn("text-base font-black tabular-nums", metrics.balance >= 0 ? "text-emerald-400" : "text-rose-400")}>
                      {formatCurrency(metrics.balance)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-end">
                  <Button
                    onClick={() => { setShowRecentlyAdded(!showRecentlyAdded); setShowRecentlyPaid(false); setShowOverdueOnly(false); setShowTodayOnly(false); }}
                    variant={showRecentlyAdded ? "default" : "outline"}
                    className={cn(
                      "rounded-xl px-3 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-white/10 bg-white/[0.02]",
                      showRecentlyAdded && "bg-primary text-primary-foreground shadow-lg shadow-primary/20 border-none"
                    )}
                  >
                    {showRecentlyAdded ? "Filtro Normal" : "Últimas Lançadas"}
                  </Button>
                  <Button
                    onClick={() => { setShowRecentlyPaid(!showRecentlyPaid); setShowRecentlyAdded(false); setShowOverdueOnly(false); setShowTodayOnly(false); }}
                    variant={showRecentlyPaid ? "default" : "outline"}
                    className={cn(
                      "rounded-xl px-3 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-white/10 bg-white/[0.02]",
                      showRecentlyPaid && "bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-500/20 border-none"
                    )}
                  >
                    {showRecentlyPaid ? "Filtro Normal" : "Últimas Pagas"}
                  </Button>
                  <Button
                    onClick={() => { setShowTodayOnly(!showTodayOnly); setShowOverdueOnly(false); setShowRecentlyAdded(false); setShowRecentlyPaid(false); }}
                    variant={showTodayOnly ? "default" : "outline"}
                    className={cn(
                      "rounded-xl px-3 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-white/10",
                      showTodayOnly 
                        ? "bg-amber-600 hover:bg-amber-500 text-white shadow-lg shadow-amber-500/20 border-none" 
                        : "hover:bg-amber-500/10 hover:text-amber-400 border-amber-500/30 text-amber-400 bg-amber-500/5"
                    )}
                  >
                    <Clock size={14} className={cn("mr-1.5", showTodayOnly ? "text-white" : "text-amber-400")} />
                    {showTodayOnly ? "Ver Todos" : `Hoje (${todayDueTransactions.length})`}
                  </Button>
                  <Button
                    onClick={() => { setShowOverdueOnly(!showOverdueOnly); setShowTodayOnly(false); setShowRecentlyAdded(false); setShowRecentlyPaid(false); }}
                    variant={showOverdueOnly ? "destructive" : "outline"}
                    className={cn(
                      "rounded-xl px-3 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-rose-500/30 text-rose-400 bg-rose-500/5 hover:bg-rose-500/15",
                      showOverdueOnly && "bg-rose-600 text-white border-none"
                    )}
                  >
                    <AlertTriangle size={14} className={cn("mr-1.5", showOverdueOnly ? "text-white" : "text-rose-400")} />
                    {showOverdueOnly ? "Ver Todos" : `Atrasados (${overdueTransactions.length})`}
                  </Button>
                  <Button
                    onClick={handlePrintReport}
                    variant="outline"
                    className="rounded-xl px-3.5 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                  >
                    <Printer size={14} className="mr-1.5 text-amber-400" />
                    Imprimir ({filteredTransactions.length})
                  </Button>
                  <Button
                    onClick={() => window.dispatchEvent(new CustomEvent("open-bjl-xml-import"))}
                    variant="outline"
                    className="rounded-xl px-3.5 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <Upload size={14} className="mr-1.5 text-emerald-400" />
                    Importar XML (30/60/90)
                  </Button>
                  <Button
                    onClick={() => window.dispatchEvent(new CustomEvent("open-bjl-quick-launch"))}
                    variant="outline"
                    className="rounded-xl px-3.5 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500 hover:text-black shadow-lg shadow-emerald-500/10"
                  >
                    <Zap size={14} className="mr-1.5" />
                    Lançamento Rápido IA
                  </Button>
                  <Button
                    onClick={handleNewCardSale}
                    variant="outline"
                    className="rounded-xl px-3.5 font-black uppercase tracking-wider text-[10px] h-9 transition-all border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500 hover:text-black shadow-lg shadow-amber-500/10"
                  >
                    <CreditCard size={14} className="mr-1.5" />
                    Venda Cartão (Bruto + Taxa)
                  </Button>
                  <Button onClick={handleNewTransaction} className="rounded-xl px-4 font-black uppercase tracking-wider text-[10px] h-9 shadow-lg shadow-primary/20"><Plus size={14} className="mr-1.5" /> Novo Fluxo</Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {(startDateFilter || endDateFilter) && (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 flex flex-col md:flex-row justify-between items-center gap-4 text-amber-200 shadow-lg shadow-amber-500/5 transition-all duration-300">
              <div className="flex items-center gap-3">
                <AlertTriangle className="text-amber-500 h-5 w-5 shrink-0" />
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-amber-500">Previsão de Caixa Necessário</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Valor total de despesas pendentes a pagar com vencimento
                    {startDateFilter && endDateFilter ? (
                      <> de <span className="font-bold text-amber-500">{startDateFilter.split('-').reverse().join('/')}</span> até <span className="font-bold text-amber-500">{endDateFilter.split('-').reverse().join('/')}</span></>
                    ) : startDateFilter ? (
                      <> a partir de <span className="font-bold text-amber-500">{startDateFilter.split('-').reverse().join('/')}</span></>
                    ) : (
                      <> até <span className="font-bold text-amber-500">{endDateFilter.split('-').reverse().join('/')}</span></>
                    )}:
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="text-xl font-black tabular-nums text-amber-500">{formatCurrency(pendingAmountInRange)}</span>
              </div>
            </div>
          )}

          <Card className="rounded-2xl border border-white/[0.07] shadow-2xl overflow-hidden bg-[#090d16]">
            <TransactionTable
              transactions={filteredTransactions}
              selectedIds={selectedIds}
              onSelect={toggleSelect}
              onSelectAll={toggleSelectAll}
              onEdit={handleEditTransaction}
              onDelete={handleDeleteTransaction}
              onPartialPayment={(transaction) => {
                setSelectedPartialTransaction(transaction);
                setIsPartialPaymentOpen(true);
              }}
            />
          </Card>
        </TabsContent>

        <TabsContent value="dre">
          {activeTab === "dre" && (
            <DRETab
              selectedDREYear={selectedDREYear}
              setSelectedDREYear={setSelectedDREYear}
              dreRegime={dreRegime}
              setDreRegime={setDreRegime}
              dreData={dreData}
              detailedExpenses={detailedExpenses}
              formatCurrency={formatCurrency}
            />
          )}
        </TabsContent>
        <TabsContent value="gastos_servicos">
          {activeTab === "gastos_servicos" && (
            <ServiceExpensesTab serviceExpenses={combinedServiceExpenses} handleNewServiceExpense={handleNewServiceExpense} handleEditServiceExpense={handleEditServiceExpense} handleDeleteServiceExpense={handleDeleteServiceExpense} formatCurrency={formatCurrency} />
          )}
        </TabsContent>
        <TabsContent value="conciliacao">
          {activeTab === "conciliacao" && (
            <ConciliationTab
              selectedAccount={selectedAccount}
              setSelectedAccount={setSelectedAccount}
              currentDateReconciliation={currentDateReconciliation}
              handlePrevMonth={handlePrevMonth}
              handleNextMonth={handleNextMonth}
              totalAccountBalance={totalAccountBalance}
              reconciliationDailyData={reconciliationDailyData}
              formatCurrency={formatCurrency}
              transactions={transactions}
              serviceOrders={serviceOrders}
              onRefresh={() => {
                fetchTransactions();
                fetchTransactionAllocations();
                fetchServiceExpenses();
              }}
            />
          )}
        </TabsContent>
        <TabsContent value="notas_fiscais" forceMount className={activeTab === "notas_fiscais" ? "block" : "hidden"}>
          <NotaFiscalTab
            onRefresh={async () => {
              await Promise.all([
                fetchTransactions(),
                fetchServiceExpenses(),
              ]);
            }}
            onNavigateToLancamentos={() => {
              setActiveTab("lancamentos");
            }}
          />
        </TabsContent>
        <TabsContent value="patrimonio">{activeTab === "patrimonio" && <AssetsTab assets={assets} handleNewAsset={handleNewAsset} formatCurrency={formatCurrency} />}</TabsContent>
      </Tabs>

      {isDialogOpen && <TransactionFormDialog open={isDialogOpen} onOpenChange={setIsDialogOpen} onSubmit={handleSubmit} onUpdate={handleUpdate} editingTransaction={editingTransaction} initialType={dialogInitialType} initialCardSale={dialogInitialCardSale} />}
      {isAssetDialogOpen && <AssetFormDialog open={isAssetDialogOpen} onOpenChange={setIsAssetDialogOpen} onSubmit={handleAssetSubmit} onUpdate={() => { }} editingAsset={editingAsset} />}
      {isServiceExpenseDialogOpen && <ServiceExpenseFormDialog open={isServiceExpenseDialogOpen} onOpenChange={setIsServiceExpenseDialogOpen} onSubmit={handleServiceExpenseSubmit} onUpdate={handleUpdateServiceExpense} editingExpense={editingServiceExpense} />}
      
      <PartialPaymentDialog
        open={isPartialPaymentOpen}
        onOpenChange={setIsPartialPaymentOpen}
        transaction={selectedPartialTransaction}
        onSubmit={handlePartialPaymentSubmit}
      />

      {/* Sidebar de Ações em Massa */}
      {selectedIds.length > 0 && (
        <div className="fixed right-0 top-0 h-full w-80 bg-background/95 backdrop-blur-xl border-l border-border shadow-2xl z-50 animate-in slide-in-from-right duration-300">
          <div className="p-6 flex flex-col h-full">
            <div className="flex justify-between items-center mb-8">
              <h3 className="font-black uppercase tracking-widest text-sm flex items-center gap-2">
                <div className="bg-primary text-primary-foreground h-6 w-6 rounded-full flex items-center justify-center text-[10px]">
                  {selectedIds.length}
                </div>
                Selecionados
              </h3>
              <Button variant="ghost" size="icon" onClick={() => setSelectedIds([])} className="rounded-full">
                <Plus className="rotate-45 h-5 w-5" />
              </Button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto">
              {selectedIds.map(id => {
                const trans = transactions.find(t => t.id === id);
                return trans ? (
                  <div key={id} className="p-3 bg-muted/30 rounded-xl border border-border/20 text-xs">
                    <p className="font-bold truncate">{trans.description}</p>
                    <p className="text-muted-foreground">{formatCurrency(trans.amount)}</p>
                  </div>
                ) : null;
              })}
            </div>

            <div className="mt-8 pt-6 border-t border-border/50">
              <div className="mb-4 flex justify-between items-center">
                <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Valor Total</span>
                <span className="text-xl font-black">
                  {formatCurrency(
                    selectedIds.reduce((acc, id) => {
                      const trans = transactions.find(t => t.id === id);
                      return acc + (trans?.amount || 0);
                    }, 0)
                  )}
                </span>
              </div>

              <Button
                onClick={handleBulkPay}
                className="w-full h-12 rounded-xl font-black uppercase tracking-widest text-xs bg-emerald-600 hover:bg-emerald-700 shadow-lg shadow-emerald-500/20"
              >
                Pagar Selecionados
              </Button>
              <Button
                variant="outline"
                onClick={() => setSelectedIds([])}
                className="w-full h-12 rounded-xl font-black uppercase tracking-widest text-xs mt-2 border-border/20"
              >
                Cancelar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Financeiro;
