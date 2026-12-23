
import React, { useState, useMemo, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MagicButton } from "@/components/ui/magic-button";
import { Plus, Calculator, FileText, Search, TrendingUp, DollarSign, Package, Trash2, Pencil, CheckCircle2, History as HistoryIcon, Settings2, Save, X, Layers, ChevronDown, ChevronRight, AlertCircle, XCircle, Printer, Filter, LayoutGrid, List, RotateCcw, Folder, FolderPlus, FolderOpen, Copy } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBudgets, Material, DeletedMaterialMeta } from "@/hooks/useBudgets";
import { useSales } from "@/hooks/useSales";
import { formatDate, getLocalDateISO } from "@/lib/salesUtils";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import BudgetPrintView from "@/components/orcamento/BudgetPrintView";
import { estimateProjectMaterials, GeminiEstimationResult } from "@/services/geminiService";
import { Sparkles, Key, UploadCloud, FileImage, Brain, Hammer, Hourglass, Check, ShieldCheck, UserCheck, UserPlus } from "lucide-react";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import { BudgetStockSyncDialog } from "@/components/orcamento/BudgetStockSyncDialog";
import { SaleClosedWorkflowDialog } from "@/components/crm/SaleClosedWorkflowDialog";
import { WhatsAppQuickDialog } from "@/components/crm/WhatsAppQuickDialog";
import { MessageSquare, Clock, PhoneCall } from "lucide-react";
import { differenceInDays } from "date-fns";
import { Sale } from "@/types/sale";
import { ModuleHeader } from "@/components/ui/ModuleHeader";
import { AnimatedBlueprintBoard } from "@/components/ui/SectorArt";

const analysisSteps = [
    "Analisando o desenho do projeto...",
    "Modelando módulos e estimando volumes de MDF...",
    "Calculando cortes e fitas de borda...",
    "Calculando dobradiças, corrediças e ferragens...",
    "Ajustando suprimentos e estimando dias de produção..."
];

interface DeletedCatalogItemUndo {
    uid: string;
    material: Material;
    deletedAt: number;
    expiresAt: number;
    wasSelected: boolean;
    previousQty?: number;
    previousRawQty?: string;
    previousCustomPrice?: number;
    previousRawPrice?: string;
    meta?: DeletedMaterialMeta;
}

const CATALOG_UNDO_DURATION_MS = 16000; // 16s totais (exibe 15s completos de contagem regressiva para retorno)

const Orcamento = () => {
    const { materials: allMaterials, budgets, loading, updateMaterial, addMaterial, deleteMaterial, permanentlyDeleteMaterial, restoreDeletedMaterial, deleteBudget, saveBudget, refreshBudgets, convertToWeeklyOrders, cancelBudgetApproval } = useBudgets();
    const { sales } = useSales();

    const closedDateByBudgetId = useMemo(() => {
        const map = new Map<string, string>();
        (sales || []).forEach(s => {
            const isClosed = s.status === 'fechado' || s.status === 'pos_venda';
            if (isClosed && s.budget_id && s.closedDate) {
                map.set(s.budget_id, s.closedDate);
            }
        });
        return map;
    }, [sales]);

    const getBudgetClosedDate = (orc: any): string | null => {
        if (!orc) return null;
        const isApproved = orc.status === 'aprovado' || orc.isAllChildrenApproved || orc.isPartiallyApproved;
        if (!isApproved) return null;
        if (orc.id && closedDateByBudgetId.has(orc.id)) {
            return closedDateByBudgetId.get(orc.id)!;
        }
        if (orc.approvedChildBudgets && orc.approvedChildBudgets.length > 0) {
            const childDates = orc.approvedChildBudgets
                .map((c: any) => closedDateByBudgetId.get(c.id))
                .filter(Boolean) as string[];
            if (childDates.length > 0) {
                return childDates.sort().reverse()[0];
            }
        }
        return null;
    };

    const getCompetenceLabel = (dateStr?: string | null): string | null => {
        if (!dateStr) return null;
        const clean = String(dateStr).split("T")[0];
        const parts = clean.split("-");
        if (parts.length !== 3) return null;
        const monthIdx = parseInt(parts[1], 10) - 1;
        const shortMonths = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
        if (monthIdx < 0 || monthIdx > 11) return null;
        return `${shortMonths[monthIdx]}/${parts[0]}`;
    };
    
    // Sort materials based on custom order
    const sortedMaterials = useMemo(() => {
        const order = ["MDF", "FITAS", "ACABAMENTO", "ACESSORIOS", "FERRAGENS", "FIXACAO", "SUPRIMENTOS", "OUTROS", "SERVICOS"];
        return [...allMaterials].sort((a, b) => {
            const indexA = order.indexOf(a.category);
            const indexB = order.indexOf(b.category);
            if (indexA === -1 && indexB === -1) return a.category.localeCompare(b.category);
            if (indexA === -1) return 1;
            if (indexB === -1) return -1;
            if (indexA !== indexB) return indexA - indexB;
            return a.name.localeCompare(b.name);
        });
    }, [allMaterials]);

    const [searchTerm, setSearchTerm] = useState("");
    const [materialSearchTerm, setMaterialSearchTerm] = useState("");
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [activeTab, setActiveTab] = useState("orcamentos");
    const [printingBudget, setPrintingBudget] = useState<any>(null);
    const [printingTab, setPrintingTab] = useState<'commercial' | 'technical'>('commercial');
    const [selectedYear, setSelectedYear] = useState<string>(new Date().getFullYear().toString());
    const [stockSyncBudget, setStockSyncBudget] = useState<any>(null);
    const [closedWorkflowSale, setClosedWorkflowSale] = useState<Sale | null>(null);
    const [isClosedWorkflowOpen, setIsClosedWorkflowOpen] = useState(false);
    const [whatsAppBudget, setWhatsAppBudget] = useState<any>(null);
    const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);
    const [followUpFilter, setFollowUpFilter] = useState<'all' | 'followup_due' | 'pending' | 'aprovado'>('all');
    const [listViewMode, setListViewMode] = useState<'list' | 'folders'>('list');
    const [selectedBudgetIds, setSelectedBudgetIds] = useState<string[]>([]);
    const [expandedFolders, setExpandedFolders] = useState<string[]>([]);
    const [expandedBudgetFolders, setExpandedBudgetFolders] = useState<string[]>([]);
    const [isMergeDialogOpen, setIsMergeDialogOpen] = useState(false);
    const [budgetsToMerge, setBudgetsToMerge] = useState<any[]>([]);
    const [mergeClientName, setMergeClientName] = useState("");
    const [mergeProjectName, setMergeProjectName] = useState("");
    const [deleteOriginalsAfterMerge, setDeleteOriginalsAfterMerge] = useState(false);
    const [isMerging, setIsMerging] = useState(false);
    const [isSavingBudget, setIsSavingBudget] = useState(false);

    const toggleBudgetFolder = (budgetId: string) => {
        setExpandedBudgetFolders(prev =>
            prev.includes(budgetId)
                ? prev.filter(id => id !== budgetId)
                : [...prev, budgetId]
        );
    };

    const extractChildIdsFromNotes = (notes?: string): string[] => {
        if (!notes || typeof notes !== 'string' || !notes.includes('<!--BJL_CHILD_IDS:')) return [];
        try {
            const match = notes.match(/<!--BJL_CHILD_IDS:([\s\S]*?)-->/);
            if (match && match[1]) {
                const parsed = JSON.parse(match[1]);
                if (Array.isArray(parsed)) return parsed.filter(Boolean);
            }
        } catch (e) {
            console.error("Erro ao extrair IDs filhos da pasta:", e);
        }
        return [];
    };

    const extractAmbientesFromNotes = (notes?: string): any[] => {
        if (!notes || typeof notes !== 'string' || !notes.includes('<!--BJL_AMBIENTES:')) return [];
        try {
            const match = notes.match(/<!--BJL_AMBIENTES:([\s\S]*?)-->/);
            if (match && match[1]) {
                const parsed = JSON.parse(match[1]);
                if (Array.isArray(parsed)) return parsed;
            }
        } catch (e) {
            console.error("Erro ao extrair ambientes:", e);
        }
        return [];
    };

    const isUnifiedBudgetCandidate = (b: any) => {
        if (extractChildIdsFromNotes(b.notes).length > 0) return true;
        const projUpper = (b.project_name || "").trim().toUpperCase();
        const ambs = extractAmbientesFromNotes(b.notes);
        if (projUpper.startsWith("PROJETO COMPLETO") && (ambs.length > 0 || projUpper.includes("+"))) return true;
        if (ambs.length > 1 && projUpper.includes("+") && !projUpper.startsWith("ORÇAMENTO:")) return true;
        return false;
    };

    const canAutoLinkLegacyChildToFolder = (parent: any, child: any) => {
        const parentTime = parent?.created_at ? new Date(parent.created_at).getTime() : 0;
        const childTime = child?.created_at ? new Date(child.created_at).getTime() : 0;
        // Pastas antigas sem BJL_CHILD_IDS foram criadas DEPOIS dos orçamentos individuais.
        // Nunca engolir orçamentos novos criados dias/meses após a pasta antiga!
        if (parentTime > 0 && childTime > parentTime + 60 * 1000) return false;
        return true;
    };

    const budgetNumberMap = useMemo(() => {
        const parentCandidates = budgets.filter(b => isUnifiedBudgetCandidate(b));
        const consumedChildIds = new Set<string>();
        const childToParentId = new Map<string, string>();

        parentCandidates.forEach(parent => {
            const explicitIds = extractChildIdsFromNotes(parent.notes);
            if (explicitIds.length > 0) {
                const matched = budgets.filter(
                    c => c.id !== parent.id && explicitIds.includes(c.id) && !consumedChildIds.has(c.id)
                );
                matched.forEach(c => {
                    consumedChildIds.add(c.id);
                    childToParentId.set(c.id, parent.id);
                });
            }
        });

        parentCandidates.forEach(parent => {
            if (Array.from(childToParentId.values()).includes(parent.id)) return;
            if (extractChildIdsFromNotes(parent.notes).length > 0) return;
            const parentClient = (parent.client_name || "").split('+')[0].trim().toUpperCase();
            const parentProjUpper = (parent.project_name || "").toUpperCase();
            const ambDescs = extractAmbientesFromNotes(parent.notes)
                .map((a: any) => (a.description || "").trim().toUpperCase())
                .filter(Boolean);

            const matched = budgets.filter(c => {
                if (c.id === parent.id) return false;
                if (isUnifiedBudgetCandidate(c)) return false;
                if (consumedChildIds.has(c.id)) return false;
                if (!canAutoLinkLegacyChildToFolder(parent, c)) return false;
                const cClient = (c.client_name || "").split('+')[0].trim().toUpperCase();
                if (cClient !== parentClient) return false;
                const cProj = (c.project_name || "").trim().toUpperCase();
                if (!cProj) return false;
                return (
                    parentProjUpper.includes(cProj) ||
                    ambDescs.some(a => a.includes(cProj) || cProj.includes(a))
                );
            });

            matched.forEach(c => {
                consumedChildIds.add(c.id);
                childToParentId.set(c.id, parent.id);
            });
        });

        // Numerar apenas os itens principais (Pastas e orçamentos avulsos), em ordem cronológica, sem pular números
        const topLevelChronological = [...budgets]
            .filter(b => !consumedChildIds.has(b.id))
            .reverse();

        const map = new Map<string, string>();
        topLevelChronological.forEach((b, idx) => {
            map.set(b.id, String(600 + idx));
        });

        // Os orçamentos de dentro da pasta recebem exatamente o mesmo número da pasta (1 único número!)
        childToParentId.forEach((parentId, childId) => {
            const parentNum = map.get(parentId);
            if (parentNum) {
                map.set(childId, parentNum);
            }
        });

        return map;
    }, [budgets]);

    const getBudgetNumber = (orc: any) => {
        if (!orc) return "000";
        if (orc.id && budgetNumberMap.has(orc.id)) {
            return budgetNumberMap.get(orc.id)!;
        }
        if (orc.budgetNumber) return String(orc.budgetNumber);
        const index = [...budgets].reverse().findIndex(b => b.id === orc.id);
        return index >= 0 ? String(600 + index) : "600";
    };

    const selectedBudgetsList = useMemo(() => {
        return budgets.filter(b => selectedBudgetIds.includes(b.id));
    }, [budgets, selectedBudgetIds]);

    const selectedBudgetsTotal = useMemo(() => {
        return selectedBudgetsList.reduce((acc, b) => acc + (Number(b.total_value) || 0), 0);
    }, [selectedBudgetsList]);

    const createUnifiedBudgetData = (selectedList: any[]) => {
        if (!selectedList || selectedList.length === 0) return null;

        const sorted = [...selectedList].sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());
        const baseBudget = sorted[0];

        const totalValue = selectedList.reduce((acc, b) => acc + (Number(b.total_value) || 0), 0);
        const totalCost = selectedList.reduce((acc, b) => acc + (Number(b.total_cost) || 0), 0);
        const daysEstimated = selectedList.reduce((acc, b) => acc + (Number(b.days_estimated) || 0), 0);

        // Agrupar e somar materiais repetidos dos orçamentos selecionados
        const groupedItemsMap = new Map<string, any>();
        selectedList.forEach(b => {
            const items = b.consolidatedBudgetItems || b.budget_items || b.items || [];
            items.forEach((item: any) => {
                const matObj = item.budget_materials || item.material || allMaterials.find(m => m.id === item.material_id);
                const desc = item.custom_description || matObj?.name || "Item";
                const key = (item.material_id || desc).toLowerCase().trim();
                const qty = Number(item.quantity) || 0;
                const uPrice = Number(item.unit_price_at_time) || 0;
                const tPrice = Number(item.total_price) || (qty * uPrice);

                const existing = groupedItemsMap.get(key);
                if (existing) {
                    existing.quantity += qty;
                    existing.total_price += tPrice;
                } else {
                    groupedItemsMap.set(key, {
                        material_id: item.material_id,
                        quantity: qty,
                        unit_price_at_time: uPrice,
                        total_price: tPrice,
                        custom_description: desc,
                        budget_materials: matObj
                    });
                }
            });
        });
        const allItems = Array.from(groupedItemsMap.values());

        // Coletar IDs dos orçamentos individuais que ficarão dentro desta pasta
        const childIdsSet = new Set<string>();
        selectedList.forEach(b => {
            const nestedIds = extractChildIdsFromNotes(b.notes);
            if (nestedIds.length > 0) {
                nestedIds.forEach(id => childIdsSet.add(id));
            } else if (b.childBudgets && b.childBudgets.length > 0) {
                b.childBudgets.forEach((c: any) => c?.id && childIdsSet.add(c.id));
            } else if (b.id) {
                childIdsSet.add(b.id);
            }
        });
        const childIds = Array.from(childIdsSet);

        const ambientes: any[] = [];
        selectedList.forEach(b => {
            const extractedAmbientes = extractAmbientesFromNotes(b.notes);
            if (extractedAmbientes.length > 0) {
                extractedAmbientes.forEach(amb => {
                    ambientes.push({
                        id: Math.random().toString(36).substring(2, 9),
                        description: (amb.description || b.project_name || "Ambiente").toUpperCase(),
                        observation: amb.observation || '',
                        value: Number(amb.value) || 0
                    });
                });
            } else {
                ambientes.push({
                    id: Math.random().toString(36).substring(2, 9),
                    description: (b.project_name || "Ambiente").toUpperCase(),
                    observation: '',
                    value: Number(b.total_value) || 0
                });
            }
        });

        const cleanNotes = (baseBudget.notes || "")
            .replace(/<!--BJL_AMBIENTES:[\s\S]*?-->/g, '')
            .replace(/<!--BJL_CARD_FEES:[\s\S]*?-->/g, '')
            .replace(/<!--BJL_CHILD_IDS:[\s\S]*?-->/g, '')
            .trim();

        const cleanClientName = baseBudget.client_name.split('+')[0].trim();
        const combinedProjectNames = selectedList.map(b => b.project_name).filter(Boolean).join(' + ');
        const unifiedProjectName = selectedList.length > 1 && !combinedProjectNames.toUpperCase().startsWith("PROJETO COMPLETO")
            ? `PROJETO COMPLETO: ${combinedProjectNames}`
            : combinedProjectNames;

        const childIdsTag = childIds.length > 1 ? `\n\n<!--BJL_CHILD_IDS:${JSON.stringify(childIds)}-->` : '';

        const unifiedBudget: any = {
            ...baseBudget,
            // Se está unificando mais de 1 orçamento, cria uma pasta nova para não sobrescrever o orçamento individual
            id: selectedList.length > 1 ? undefined : baseBudget.id,
            budgetNumber: getBudgetNumber(baseBudget),
            isUnified: true,
            client_name: cleanClientName || baseBudget.client_name,
            project_name: unifiedProjectName,
            total_value: totalValue,
            total_cost: totalCost,
            days_estimated: daysEstimated,
            budget_items: allItems,
            notes: `${cleanNotes}\n\n<!--BJL_AMBIENTES:${JSON.stringify(ambientes)}-->${childIdsTag}`
        };

        return { unifiedBudget, ambientes, refNumber: getBudgetNumber(baseBudget), childIds };
    };

    const handleOpenUnifiedPrint = (budgetsList: any[]) => {
        const data = createUnifiedBudgetData(budgetsList);
        if (!data) return;
        setPrintingBudget(data.unifiedBudget);
        setPrintingTab('commercial');
    };

    const handleOpenMergeModalWithBudgets = (budgetsList: any[]) => {
        if (budgetsList.length < 2) {
            toast.error("É necessário selecionar pelo menos 2 orçamentos para juntar na pasta.");
            return;
        }
        setBudgetsToMerge(budgetsList);
        const base = budgetsList[0];
        const cleanClient = base.client_name.split('+')[0].trim();
        setMergeClientName(cleanClient || base.client_name);
        const projectNames = budgetsList.map(b => b.project_name).filter(Boolean).join(' + ');
        setMergeProjectName(
            projectNames.toUpperCase().startsWith("PROJETO COMPLETO")
                ? projectNames
                : `PROJETO COMPLETO: ${projectNames}`
        );
        setDeleteOriginalsAfterMerge(false);
        setIsMergeDialogOpen(true);
    };

    const handleConfirmMerge = async () => {
        if (budgetsToMerge.length < 2) {
            toast.error("Selecione pelo menos 2 orçamentos para juntar na pasta");
            return;
        }
        setIsMerging(true);
        try {
            const data = createUnifiedBudgetData(budgetsToMerge);
            if (!data) return;

            const itemsToSave = data.unifiedBudget.budget_items.map((i: any) => ({
                material_id: i.material_id,
                quantity: Number(i.quantity) || 1,
                unit_price_at_time: Number(i.unit_price_at_time) || 0,
                total_price: Number(i.total_price) || 0,
                custom_description: i.custom_description || null
            }));

            const budgetDataToSave = {
                client_name: mergeClientName.trim() || data.unifiedBudget.client_name,
                project_name: mergeProjectName.trim() || data.unifiedBudget.project_name,
                days_estimated: data.unifiedBudget.days_estimated || 1,
                markup_factor: data.unifiedBudget.markup_factor || 1.22,
                card_fee_percent: data.unifiedBudget.card_fee_percent || 18,
                total_cost: data.unifiedBudget.total_cost || 0,
                total_value: data.unifiedBudget.total_value || 0,
                notes: data.unifiedBudget.notes,
                status: 'em_elaboracao'
            };

            const savedFolder = await saveBudget(budgetDataToSave, itemsToSave);
            if (savedFolder) {
                if (deleteOriginalsAfterMerge) {
                    for (const oldB of budgetsToMerge) {
                        await deleteBudget(oldB.id);
                    }
                }
                setSelectedBudgetIds([]);
                setIsMergeDialogOpen(false);
                if (savedFolder.id) {
                    setExpandedBudgetFolders(prev => prev.includes(savedFolder.id) ? prev : [...prev, savedFolder.id]);
                }
                toast.success("Pasta do projeto criada com os orçamentos e lista de materiais!");
            }
        } catch (e: any) {
            toast.error("Erro ao unificar orçamentos: " + (e.message || "Erro desconhecido"));
        } finally {
            setIsMerging(false);
        }
    };

    const toggleFolder = (clientKey: string) => {
        setExpandedFolders(prev => 
            prev.includes(clientKey) 
                ? prev.filter(k => k !== clientKey) 
                : [...prev, clientKey]
        );
    };

    // Spotlight effect tracker with cached rect to avoid layout thrashing
    const handleCardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
        if (typeof window !== "undefined" && window.innerWidth < 1024) return;
        const card = e.currentTarget;
        let rect = (card as any)._cachedRect;
        if (!rect) {
            rect = card.getBoundingClientRect();
            (card as any)._cachedRect = rect;
        }
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        card.style.setProperty("--mouse-x", `${x}px`);
        card.style.setProperty("--mouse-y", `${y}px`);
    };

    const handleCardMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
        delete (e.currentTarget as any)._cachedRect;
    };

    const getBudgetDaysSinceCreation = (budget: any) => {
        if (!budget?.created_at) return 0;
        try {
            return differenceInDays(new Date(), new Date(budget.created_at));
        } catch {
            return 0;
        }
    };

    const availableYears = useMemo(() => {
        const years = new Set<string>();
        budgets.forEach(b => {
            if (b.created_at) {
                const year = new Date(b.created_at).getFullYear().toString();
                if (!isNaN(parseInt(year))) years.add(year);
            }
            const closedDt = closedDateByBudgetId.get(b.id);
            if (closedDt && closedDt.length >= 4) {
                const closedYr = closedDt.slice(0, 4);
                if (!isNaN(parseInt(closedYr))) years.add(closedYr);
            }
        });
        
        // Add current year and the next 5 years
        const currentYear = new Date().getFullYear();
        for (let i = 0; i <= 5; i++) {
            years.add((currentYear + i).toString());
        }
        
        return Array.from(years).sort();
    }, [budgets, closedDateByBudgetId]);

    const filteredBudgetsByYear = useMemo(() => {
        return budgets.filter(b => {
            if (!b.created_at) return selectedYear === "2026"; // Fallback for old data
            const createdYear = new Date(b.created_at).getFullYear().toString();
            const closedYear = closedDateByBudgetId.get(b.id)?.slice(0, 4);
            return createdYear === selectedYear || (b.status === 'aprovado' && closedYear === selectedYear);
        });
    }, [budgets, selectedYear, closedDateByBudgetId]);

    // Organiza orçamentos unificados como "Pastas" contendo os orçamentos individuais e materiais somados
    const organizedBudgetsByYear = useMemo(() => {
        const parentCandidates = filteredBudgetsByYear.filter(b => isUnifiedBudgetCandidate(b));
        const consumedChildIds = new Set<string>();
        const childrenByParentId = new Map<string, any[]>();

        // 1º passo: Vincular pelos IDs explícitos salvos em <!--BJL_CHILD_IDS:...-->
        parentCandidates.forEach(parent => {
            const explicitIds = extractChildIdsFromNotes(parent.notes);
            if (explicitIds.length > 0) {
                const matched = budgets.filter(
                    c => c.id !== parent.id && explicitIds.includes(c.id) && !consumedChildIds.has(c.id)
                );
                if (matched.length > 0) {
                    matched.forEach(c => consumedChildIds.add(c.id));
                    childrenByParentId.set(parent.id, matched);
                }
            }
        });

        // 2º passo: Vincular automaticamente orçamentos legados "PROJETO COMPLETO:" criados junto/após seus filhos
        parentCandidates.forEach(parent => {
            if (childrenByParentId.has(parent.id)) return;
            if (extractChildIdsFromNotes(parent.notes).length > 0) return;
            const parentClient = (parent.client_name || "").split('+')[0].trim().toUpperCase();
            const parentProjUpper = (parent.project_name || "").toUpperCase();
            const ambDescs = extractAmbientesFromNotes(parent.notes)
                .map((a: any) => (a.description || "").trim().toUpperCase())
                .filter(Boolean);

            const matched = filteredBudgetsByYear.filter(c => {
                if (c.id === parent.id) return false;
                if (isUnifiedBudgetCandidate(c)) return false;
                if (consumedChildIds.has(c.id)) return false;
                if (!canAutoLinkLegacyChildToFolder(parent, c)) return false;
                const cClient = (c.client_name || "").split('+')[0].trim().toUpperCase();
                if (cClient !== parentClient) return false;

                const cProj = (c.project_name || "").trim().toUpperCase();
                if (!cProj) return false;

                return (
                    parentProjUpper.includes(cProj) ||
                    ambDescs.some(a => a.includes(cProj) || cProj.includes(a))
                );
            });

            if (matched.length > 0) {
                matched.forEach(c => consumedChildIds.add(c.id));
                childrenByParentId.set(parent.id, matched);
            }
        });

        const categoryOrder = ["MDF", "FITAS", "ACABAMENTO", "ACESSORIOS", "FERRAGENS", "FIXACAO", "SUPRIMENTOS", "OUTROS", "SERVICOS"];

        // 3º passo: Montar lista final de itens do topo (pastas unificadas + orçamentos avulsos que não estão dentro de pasta)
        return filteredBudgetsByYear
            .filter(b => !consumedChildIds.has(b.id))
            .map(b => {
                const childBudgets = childrenByParentId.get(b.id) || [];
                const isFolder = childBudgets.length > 0 || isUnifiedBudgetCandidate(b);

                const approvedChildBudgets = childBudgets.filter((c: any) => c.status === 'aprovado');
                const isPartiallyApproved = approvedChildBudgets.length > 0 && approvedChildBudgets.length < childBudgets.length;
                const isAllChildrenApproved = childBudgets.length > 0 && approvedChildBudgets.length === childBudgets.length;
                const approvedChildrenValue = approvedChildBudgets.reduce((acc: number, c: any) => acc + (Number(c.total_value) || 0), 0);

                // Se o cliente fechou apenas 1 (ou alguns) dos orçamentos da pasta, os materiais para comprar são APENAS os dos ambientes fechados!
                const activeChildrenForMaterials = approvedChildBudgets.length > 0 ? approvedChildBudgets : childBudgets;
                const hasChildItems = activeChildrenForMaterials.some(c => (c.budget_items || c.items || []).length > 0);
                const sourceBudgets = (activeChildrenForMaterials.length > 0 && hasChildItems) ? activeChildrenForMaterials : [b];

                const groupedMaterials = new Map<string, any>();
                sourceBudgets.forEach(src => {
                    const envName = src.project_name || "Ambiente";
                    const items = src.budget_items || src.items || [];
                    items.forEach((item: any) => {
                        const matObj = item.budget_materials || item.material || allMaterials.find(m => m.id === item.material_id);
                        const name = item.custom_description || matObj?.name || "Material";
                        const category = matObj?.category || "OUTROS";
                        const supplier = matObj?.supplier || "Outros";
                        const unit = matObj?.unit || "UN";
                        const qty = Number(item.quantity) || 0;
                        if (qty <= 0) return;

                        const uPrice = Number(item.unit_price_at_time) || Number(matObj?.unit_price) || 0;
                        const tPrice = Number(item.total_price) || (qty * uPrice);
                        const key = (item.material_id || name).toLowerCase().trim();

                        const existing = groupedMaterials.get(key);
                        if (existing) {
                            existing.quantity += qty;
                            existing.total_price += tPrice;
                            existing.breakdown.push({ envName, qty });
                        } else {
                            groupedMaterials.set(key, {
                                material_id: item.material_id,
                                name,
                                category,
                                supplier,
                                unit,
                                quantity: qty,
                                unit_price_at_time: uPrice,
                                total_price: tPrice,
                                custom_description: item.custom_description || name,
                                budget_materials: matObj || { name, category, supplier, unit, unit_price: uPrice },
                                breakdown: [{ envName, qty }]
                            });
                        }
                    });
                });

                const allConsolidated = Array.from(groupedMaterials.values()).sort((a, bItem) => {
                    const idxA = categoryOrder.indexOf(a.category);
                    const idxB = categoryOrder.indexOf(bItem.category);
                    if (idxA !== idxB) return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
                    return a.name.localeCompare(bItem.name);
                });

                const materialsToBuy = allConsolidated.filter(m => m.category !== "SERVICOS");
                const totalMaterialsCost = materialsToBuy.reduce((acc, m) => acc + (Number(m.total_price) || 0), 0);
                const childrenSumValue = childBudgets.reduce((acc, c) => acc + (Number(c.total_value) || 0), 0);

                return {
                    ...b,
                    isFolder,
                    childBudgets,
                    approvedChildBudgets,
                    isPartiallyApproved,
                    isAllChildrenApproved,
                    approvedChildrenValue,
                    childrenSumValue,
                    consolidatedBudgetItems: allConsolidated,
                    materialsToBuy,
                    totalMaterialsCost
                };
            });
    }, [filteredBudgetsByYear, budgets, allMaterials]);

    const filteredBudgets = useMemo(() => {
        const query = searchTerm.toLowerCase().trim();
        return organizedBudgetsByYear.filter(b => {
            const matchesParent =
                b.client_name.toLowerCase().includes(query) ||
                b.project_name.toLowerCase().includes(query);
            const matchesChild = (b.childBudgets || []).some((c: any) =>
                (c.client_name || "").toLowerCase().includes(query) ||
                (c.project_name || "").toLowerCase().includes(query)
            );
            if (query && !matchesParent && !matchesChild) return false;

            if (followUpFilter === 'all') return true;
            if (followUpFilter === 'aprovado') return b.status === 'aprovado' || b.isPartiallyApproved || b.isAllChildrenApproved;
            if (followUpFilter === 'pending') return b.status !== 'aprovado' && !b.isAllChildrenApproved && b.status !== 'rejeitado';
            if (followUpFilter === 'followup_due') {
                const days = getBudgetDaysSinceCreation(b);
                return b.status !== 'aprovado' && !b.isAllChildrenApproved && !b.isPartiallyApproved && b.status !== 'rejeitado' && days >= 3;
            }
            return true;
        });
    }, [organizedBudgetsByYear, searchTerm, followUpFilter]);

    const groupedBudgetsByClient = useMemo(() => {
        const groups: { [key: string]: { client_name: string; budgets: any[]; totalValue: number; materialsToBuy: any[] } } = {};

        filteredBudgets.forEach(b => {
            const baseName = b.client_name.split('+')[0].trim().toUpperCase();
            const key = baseName || b.client_name.trim().toUpperCase();

            if (!groups[key]) {
                groups[key] = {
                    client_name: baseName || b.client_name,
                    budgets: [],
                    totalValue: 0,
                    materialsToBuy: []
                };
            }
            groups[key].budgets.push(b);
            groups[key].totalValue += (Number(b.total_value) || 0);
        });

        // Consolidar materiais por pasta de cliente também
        Object.values(groups).forEach(group => {
            const matMap = new Map<string, any>();
            group.budgets.forEach(b => {
                (b.materialsToBuy || []).forEach((m: any) => {
                    const key = (m.material_id || m.name).toLowerCase().trim();
                    const existing = matMap.get(key);
                    if (existing) {
                        existing.quantity += m.quantity;
                        existing.total_price += m.total_price;
                        existing.breakdown.push(...(m.breakdown || []));
                    } else {
                        matMap.set(key, {
                            ...m,
                            breakdown: [...(m.breakdown || [])]
                        });
                    }
                });
            });
            group.materialsToBuy = Array.from(matMap.values());
        });

        return Object.values(groups);
    }, [filteredBudgets]);

    const handleCopyFolderMaterials = async (orc: any) => {
        const materials = orc.materialsToBuy || [];
        if (materials.length === 0) {
            toast.info("Nenhum material listado para compra nesta pasta.");
            return;
        }
        let text = `📦 *MATERIAIS PARA COMPRAR - BJL PLANEJADOS*\n`;
        text += `Cliente: ${orc.client_name}\n`;
        text += `Projeto: ${orc.project_name}\n`;
        if (orc.childBudgets?.length > 0) {
            text += `Ambientes: ${orc.childBudgets.map((c: any) => c.project_name).join(" + ")}\n`;
        }
        text += `Data: ${new Date().toLocaleDateString("pt-BR")}\n\n`;
        text += `*Relação de Materiais Somados:*\n`;
        materials.forEach((m: any, idx: number) => {
            const breakdownStr = m.breakdown && m.breakdown.length > 1
                ? ` (${m.breakdown.map((b: any) => `${b.envName}: ${b.qty}`).join(" + ")})`
                : "";
            text += `${idx + 1}. ${m.name} — *${m.quantity} ${m.unit}*${breakdownStr}\n`;
        });
        try {
            await navigator.clipboard.writeText(text);
            toast.success("Lista de materiais para compra copiada!");
        } catch {
            toast.error("Não foi possível copiar a lista.");
        }
    };

    const handleDeleteFolderOrBudget = async (orc: any) => {
        if (orc.childBudgets && orc.childBudgets.length > 0) {
            if (!confirm(`Deseja excluir a pasta unificada "${orc.project_name}" de "${orc.client_name}"?`)) {
                return;
            }
            const alsoDeleteChildren = confirm(
                `Deseja excluir TAMBÉM os ${orc.childBudgets.length} orçamentos individuais (${orc.childBudgets.map((c: any) => c.project_name).join(", ")})?\n\n• Clique em "OK" para excluir TUDO.\n• Clique em "Cancelar" para apenas DESFAZER A PASTA e manter os ${orc.childBudgets.length} orçamentos separados.`
            );
            await deleteBudget(orc.id);
            if (alsoDeleteChildren) {
                for (const child of orc.childBudgets) {
                    await deleteBudget(child.id);
                }
            } else {
                toast.info("Pasta desfeita! Os orçamentos individuais voltaram para a lista.");
            }
        } else {
            if (confirm(`Tem certeza que deseja excluir o orçamento "${orc.project_name}" de "${orc.client_name}"?`)) {
                await deleteBudget(orc.id);
            }
        }
    };

    // Form State & CRM Integration
    const [searchParams, setSearchParams] = useSearchParams();
    const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
    const [crmClientsList, setCrmClientsList] = useState<Array<{ id: string; name: string; phone?: string; type: 'lead' | 'client'; status?: string; product?: string }>>([]);
    const [isClientSuggestionsOpen, setIsClientSuggestionsOpen] = useState(false);

    const getDefaultBudgetFormData = () => {
        const fee10 = typeof window !== 'undefined' ? parseFloat(localStorage.getItem("bjl_card_fee_10") || "11") : 11;
        const fee21 = typeof window !== 'undefined' ? parseFloat(localStorage.getItem("bjl_card_fee_21") || "18") : 18;
        const dailyCost = typeof window !== 'undefined' ? parseFloat(localStorage.getItem("bjl_daily_fixed_cost") || "470") : 470;
        const margin = typeof window !== 'undefined' ? parseFloat(localStorage.getItem("bjl_default_profit_margin") || "15") : 15;
        const comm = typeof window !== 'undefined' ? parseFloat(localStorage.getItem("bjl_commission") || "3") : 3;
        const tx = typeof window !== 'undefined' ? parseFloat(localStorage.getItem("bjl_tax") || "4") : 4;

        return {
            client_name: "",
            project_name: "",
            days_estimated: 1,
            daily_fixed_cost: isNaN(dailyCost) ? 470 : dailyCost,
            profit_margin: isNaN(margin) ? 15 : margin,
            commission: isNaN(comm) ? 3 : comm,
            tax: isNaN(tx) ? 4 : tx,
            installment_fee: isNaN(fee10) ? 11 : fee10,
            installment_fee_21: isNaN(fee21) ? 18 : fee21,
            notes: ""
        };
    };

    const [formData, setFormData] = useState(getDefaultBudgetFormData());

    const [editingBudgetId, setEditingBudgetId] = useState<string | null>(null);

    // Carregar Leads do CRM e Clientes da Base para Autocomplete
    useEffect(() => {
        const loadCrmAndClients = async () => {
            try {
                const [salesRes, clientsRes] = await Promise.all([
                    supabase.from('sales').select('id, client_name, client_phone, product, status, budget_id').order('created_at', { ascending: false }).limit(60),
                    supabase.from('clients').select('id, name, phone').order('name', { ascending: true }).limit(60),
                ]);

                const combined: Array<{ id: string; name: string; phone?: string; type: 'lead' | 'client'; status?: string; product?: string }> = [];

                if (salesRes.data) {
                    salesRes.data.forEach(s => {
                        if (!s.client_name) return;
                        const isOpenUnlinkedLead =
                            !s.budget_id &&
                            !['fechado', 'pos_venda', 'nao_fechou'].includes(s.status || '');
                        if (isOpenUnlinkedLead) {
                            combined.push({
                                id: s.id,
                                name: s.client_name,
                                phone: s.client_phone || undefined,
                                type: 'lead',
                                status: s.status,
                                product: s.product ? s.product.replace(/^(?:Orçamento:\s*)+/i, '').trim() : undefined,
                            });
                        } else if (!combined.some(item => item.name.trim().toLowerCase() === s.client_name.trim().toLowerCase())) {
                            combined.push({
                                id: `client-from-sale-${s.id}`,
                                name: s.client_name,
                                phone: s.client_phone || undefined,
                                type: 'client',
                            });
                        }
                    });
                }

                if (clientsRes.data) {
                    clientsRes.data.forEach(c => {
                        if (c.name && !combined.some(item => item.name.toLowerCase() === c.name.toLowerCase())) {
                            combined.push({
                                id: c.id,
                                name: c.name,
                                phone: c.phone || undefined,
                                type: 'client',
                            });
                        }
                    });
                }

                setCrmClientsList(combined);
            } catch (err) {
                console.error("Erro ao carregar lista de leads/clientes para orçamento:", err);
            }
        };

        loadCrmAndClients();
    }, []);

    // Escutar parâmetros de URL vindos do CRM, Ação Rápida ou Medição Tablet IA
    useEffect(() => {
        const clientParam = searchParams.get("client");
        const saleIdParam = searchParams.get("saleId");
        const budgetIdParam = searchParams.get("budgetId");
        const projectParam = searchParams.get("project");
        const openNewParam = searchParams.get("new");
        const fromMedicaoParam = searchParams.get("fromMedicao");

        if (fromMedicaoParam === "true") {
            const rawBridge = sessionStorage.getItem("bjl_medicao_to_orcamento");
            if (rawBridge) {
                try {
                    const parsed = JSON.parse(rawBridge);
                    setEditingBudgetId(null);
                    setFormData(prev => ({
                        ...prev,
                        client_name: parsed.clientName || prev.client_name,
                        project_name: parsed.projectName || prev.project_name || "Móveis Planejados",
                        days_estimated: Number(parsed.daysEstimated) || prev.days_estimated || 4,
                        notes: parsed.notes || prev.notes,
                    }));

                    // Pré-selecionar chapas de MDF ou ferragens citadas no briefing da medição
                    if (allMaterials.length > 0 && Array.isArray(parsed.rooms)) {
                        const matchedIds: string[] = [];
                        const nextQty: Record<string, number> = {};
                        const nextRawQty: Record<string, string> = {};
                        const searchCorpus = parsed.rooms
                            .map((r: any) => `${r.mdfInternal || ""} ${r.mdfExternal || ""} ${r.hardwareNotes || ""} ${r.summary || ""}`)
                            .join(" ")
                            .toLowerCase();

                        if (searchCorpus.includes("branco")) {
                            const mdfBranco = allMaterials.find(m => m.category === "MDF" && m.name.toLowerCase().includes("branco"));
                            if (mdfBranco) {
                                matchedIds.push(mdfBranco.id);
                                const estSheets = Math.max(2, parsed.rooms.length * 3);
                                nextQty[mdfBranco.id] = estSheets;
                                nextRawQty[mdfBranco.id] = String(estSheets);
                            }
                        }

                        if (matchedIds.length > 0) {
                            setSelectedMaterialIds(prev => Array.from(new Set([...prev, ...matchedIds])));
                            setQuantities(prev => ({ ...prev, ...nextQty }));
                            setRawQuantities(prev => ({ ...prev, ...nextRawQty }));
                        }
                    }

                    setIsDialogOpen(true);
                    toast.success(`Dados da medição de ${parsed.clientName} importados para o orçamento!`);
                } catch (e) {
                    console.error("Erro ao ler ponte de medição:", e);
                }
                sessionStorage.removeItem("bjl_medicao_to_orcamento");
            }
            setSearchParams({}, { replace: true });
            return;
        }

        if (budgetIdParam && budgets.length > 0) {
            const foundBudget = budgets.find(b => b.id === budgetIdParam);
            if (foundBudget) {
                handleEditBudget(foundBudget);
                toast.info(`Orçamento de ${foundBudget.client_name} aberto!`);
                setSearchParams({}, { replace: true });
                return;
            }
        }

        if (clientParam && (openNewParam === "true" || saleIdParam)) {
            setFormData(prev => ({
                ...prev,
                client_name: clientParam,
                project_name: projectParam && projectParam !== "Projeto de Móveis" ? projectParam : (prev.project_name || "Móveis Planejados"),
            }));
            if (saleIdParam) {
                setSelectedSaleId(saleIdParam);
            }
            setIsDialogOpen(true);
            toast.info(`Orçamento iniciado para o lead: ${clientParam}`);
            setSearchParams({}, { replace: true });
            return;
        }

        if (openNewParam === "true" && !clientParam) {
            setEditingBudgetId(null);
            setFormData(getDefaultBudgetFormData());
            setIsDialogOpen(true);
            setSearchParams({}, { replace: true });
        }
    }, [searchParams, setSearchParams, budgets, allMaterials]);

    // Filtrar sugestões de clientes do CRM conforme digitação
    const filteredCrmClients = useMemo(() => {
        const query = (formData.client_name || "").toLowerCase().trim();
        if (!query) return crmClientsList.slice(0, 10);
        return crmClientsList.filter(c =>
            c.name.toLowerCase().includes(query) ||
            (c.phone && c.phone.includes(query)) ||
            (c.product && c.product.toLowerCase().includes(query))
        ).slice(0, 10);
    }, [crmClientsList, formData.client_name]);

    // AI Vision Estimator States
    const [activeRightTab, setActiveRightTab] = useState("manual");
    const [geminiKey, setGeminiKey] = useState("");
    const [selectedImage, setSelectedImage] = useState<string | null>(null);
    const [selectedImageName, setSelectedImageName] = useState("");
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [analysisStep, setAnalysisStep] = useState(0);
    const [aiResult, setAiResult] = useState<GeminiEstimationResult | null>(null);
    const [aiError, setAiError] = useState<string | null>(null);

    useEffect(() => {
        const storedKey = localStorage.getItem("bjl_gemini_api_key") || "";
        setGeminiKey(storedKey);
    }, []);

    // Checklist state: stores numeric quantities for ALL materials
    const [quantities, setQuantities] = useState<Record<string, number>>({});
    // Raw quantities state: keeps exact user input strings (e.g. "" while backspacing, or "10.5")
    const [rawQuantities, setRawQuantities] = useState<Record<string, string>>({});

    // Custom prices state: stores price overrides for this specific budget
    const [customPrices, setCustomPrices] = useState<Record<string, number>>({});
    // Raw prices state: keeps exact user input strings for prices
    const [rawPrices, setRawPrices] = useState<Record<string, string>>({});

    // Selected material IDs: list of materials added to this budget
    const [selectedMaterialIds, setSelectedMaterialIds] = useState<string[]>([]);

    const [isEditMaterialDialogOpen, setIsEditMaterialDialogOpen] = useState(false);
    const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);

    const [isNewMaterialDialogOpen, setIsNewMaterialDialogOpen] = useState(false);
    const [newMaterial, setNewMaterial] = useState({
        name: "",
        category: "OUTROS",
        supplier: "CHM Morais",
        unit: "UNIDADE",
        unit_price: 0
    });

    // Fila de Retorno (15+ segundos) para exclusão permanente de itens no Ajustar Orçamento
    const [deletedCatalogUndoQueue, setDeletedCatalogUndoQueue] = useState<DeletedCatalogItemUndo[]>([]);
    const [undoClockNow, setUndoClockNow] = useState<number>(() => Date.now());
    const [isRestoringCatalogItem, setIsRestoringCatalogItem] = useState<boolean>(false);
    const pendingDeletePromisesRef = useRef<Map<string, Promise<{ ok: boolean; meta: DeletedMaterialMeta }>>>(new Map());

    useEffect(() => {
        if (deletedCatalogUndoQueue.length === 0) return;
        const interval = setInterval(() => {
            const now = Date.now();
            setUndoClockNow(now);
            setDeletedCatalogUndoQueue((prev) => {
                const active = prev.filter((entry) => entry.expiresAt > now);
                if (active.length !== prev.length) {
                    prev.forEach((entry) => {
                        if (entry.expiresAt <= now) {
                            pendingDeletePromisesRef.current.delete(entry.uid);
                        }
                    });
                }
                return active;
            });
        }, 250);
        return () => clearInterval(interval);
    }, [deletedCatalogUndoQueue.length]);

    const handlePermanentDeleteCatalogItem = (e: React.MouseEvent, item: Material) => {
        e.stopPropagation();
        e.preventDefault();

        const rawParsedQty = parseFloat(String(rawQuantities[item.id] || "").replace(",", ".")) || 0;
        const wasSelected =
            selectedMaterialIds.includes(item.id) || (quantities[item.id] || 0) > 0 || rawParsedQty > 0;
        const previousQty = quantities[item.id];
        const previousRawQty = rawQuantities[item.id];
        const previousCustomPrice = customPrices[item.id];
        const previousRawPrice = rawPrices[item.id];

        if (wasSelected) {
            handleRemoveMaterial(item.id);
        }

        const now = Date.now();
        const uid = `${item.id}-${now}`;
        const undoEntry: DeletedCatalogItemUndo = {
            uid,
            material: item,
            deletedAt: now,
            expiresAt: now + CATALOG_UNDO_DURATION_MS,
            wasSelected,
            previousQty,
            previousRawQty,
            previousCustomPrice,
            previousRawPrice,
        };

        setUndoClockNow(now);
        setDeletedCatalogUndoQueue((prev) => [undoEntry, ...prev]);

        const deletePromise = permanentlyDeleteMaterial(item, { silent: true });
        pendingDeletePromisesRef.current.set(uid, deletePromise);

        deletePromise.then((res) => {
            setDeletedCatalogUndoQueue((prev) =>
                prev.map((entry) =>
                    entry.uid === uid ? { ...entry, meta: res.meta } : entry
                )
            );
        });
    };

    const handleUndoDeleteCatalogItem = async (targetUid?: string) => {
        const entry = targetUid
            ? deletedCatalogUndoQueue.find((x) => x.uid === targetUid)
            : deletedCatalogUndoQueue[0];
        if (!entry || isRestoringCatalogItem) return;

        setIsRestoringCatalogItem(true);
        setDeletedCatalogUndoQueue((prev) => prev.filter((x) => x.uid !== entry.uid));

        try {
            let resolvedMeta = entry.meta;
            const pendingPromise = pendingDeletePromisesRef.current.get(entry.uid);
            if (pendingPromise) {
                const res = await pendingPromise;
                resolvedMeta = res.meta;
                pendingDeletePromisesRef.current.delete(entry.uid);
            }

            const restored = await restoreDeletedMaterial(entry.material, resolvedMeta);
            if (restored) {
                if (entry.wasSelected) {
                    setSelectedMaterialIds((prev) =>
                        prev.includes(entry.material.id) ? prev : [...prev, entry.material.id]
                    );
                    if (entry.previousQty !== undefined) {
                        setQuantities((prev) => ({ ...prev, [entry.material.id]: entry.previousQty! }));
                    }
                    if (entry.previousRawQty !== undefined) {
                        setRawQuantities((prev) => ({ ...prev, [entry.material.id]: entry.previousRawQty! }));
                    }
                    if (entry.previousCustomPrice !== undefined) {
                        setCustomPrices((prev) => ({ ...prev, [entry.material.id]: entry.previousCustomPrice! }));
                    }
                    if (entry.previousRawPrice !== undefined) {
                        setRawPrices((prev) => ({ ...prev, [entry.material.id]: entry.previousRawPrice! }));
                    }
                }
                toast.success(`Item "${entry.material.name}" restaurado ao catálogo!`);
            }
        } finally {
            setIsRestoringCatalogItem(false);
        }
    };

    // Cycle loading steps
    useEffect(() => {
        let interval: any;
        if (isAnalyzing) {
            interval = setInterval(() => {
                setAnalysisStep(prev => (prev + 1) % analysisSteps.length);
            }, 2500);
        } else {
            setAnalysisStep(0);
        }
        return () => clearInterval(interval);
    }, [isAnalyzing]);

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setSelectedImageName(file.name);
        setAiError(null);

        const reader = new FileReader();
        reader.onloadend = () => {
            setSelectedImage(reader.result as string);
        };
        reader.readAsDataURL(file);
    };

    const handleAnalyzeProject = async () => {
        if (!selectedImage) {
            toast.error("Por favor, selecione uma imagem do projeto.");
            return;
        }

        setIsAnalyzing(true);
        setAiError(null);
        setAiResult(null);

        try {
            // Map Materials to the catalog type expected by the Gemini service
            const catalog = allMaterials.map(m => ({
                id: m.id,
                name: m.name,
                category: m.category,
                unit: m.unit,
                unit_price: m.unit_price
            }));

            const result = await estimateProjectMaterials(geminiKey || undefined, selectedImage, catalog);
            setAiResult(result);
            toast.success("Análise concluída com sucesso!");
        } catch (err: any) {
            console.error("Gemini Analysis Error:", err);
            setAiError(err.message || "Ocorreu um erro ao analisar o projeto.");
            toast.error(err.message || "Erro na análise da IA.");
        } finally {
            setIsAnalyzing(false);
        }
    };

    const handleSaveGeminiKeyLocally = () => {
        if (!geminiKey) {
            toast.error("Chave inválida.");
            return;
        }
        localStorage.setItem("bjl_gemini_api_key", geminiKey);
        toast.success("Chave salva localmente no navegador!");
    };

    const handleApplyAiEstimation = () => {
        if (!aiResult) return;

        // Reset quantities to reflect the AI recommendation
        const resetQuantities: Record<string, number> = {};
        const resetRawQuantities: Record<string, string> = {};
        const nextSelectedIds: string[] = [];

        aiResult.items.forEach(item => {
            const material = allMaterials.find(m => m.id === item.id);
            if (material && item.qty > 0) {
                resetQuantities[item.id] = item.qty;
                resetRawQuantities[item.id] = String(item.qty);
                if (!nextSelectedIds.includes(item.id)) {
                    nextSelectedIds.push(item.id);
                }
            }
        });

        setQuantities(resetQuantities);
        setRawQuantities(resetRawQuantities);
        setSelectedMaterialIds(nextSelectedIds);

        // Also suggest production days
        if (aiResult.days_estimated > 0) {
            setFormData(prev => ({
                ...prev,
                days_estimated: aiResult.days_estimated
            }));
        }

        toast.success("Itens sugeridos pela IA aplicados ao orçamento!");
        
        // Reset analysis state and switch back to manual tab for review
        setSelectedImage(null);
        setSelectedImageName("");
        setAiResult(null);
        setActiveRightTab("manual");
    };

    const handleAddMaterial = async () => {
        if (!newMaterial.name) {
            toast.error("Informe o nome do item");
            return;
        }
        const success = await addMaterial(newMaterial);
        if (success) {
            setIsNewMaterialDialogOpen(false);
            setNewMaterial({ name: "", category: "OUTROS", supplier: "CHM Morais", unit: "UNIDADE", unit_price: 0 });
        }
    };

    const handleUpdateMaterial = async () => {
        if (!editingMaterial || !editingMaterial.name) return;
        const success = await updateMaterial(editingMaterial.id, {
            name: editingMaterial.name,
            category: editingMaterial.category,
            supplier: editingMaterial.supplier || "CHM Morais",
            unit: editingMaterial.unit,
            unit_price: editingMaterial.unit_price
        });
        if (success) {
            setIsEditMaterialDialogOpen(false);
            setEditingMaterial(null);
        }
    };

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
    };

    const getStatusBadge = (status: string, budget?: any) => {
        if (budget?.isPartiallyApproved) {
            const closedNames = (budget.approvedChildBudgets || []).map((c: any) => c.project_name).join(" + ");
            return (
                <div className="flex flex-col sm:items-end items-start gap-1">
                    <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 font-black uppercase text-[9px] tracking-wider px-2.5 py-0.5">
                        ✓ Fechado ({budget.approvedChildBudgets.length}/{budget.childBudgets.length}): {closedNames}
                    </Badge>
                    <span className="text-[8px] font-bold uppercase text-amber-400/80">
                        Restante em aberto na pasta
                    </span>
                </div>
            );
        }

        const effectiveStatus = budget?.isAllChildrenApproved ? 'aprovado' : status;
        const days = budget ? getBudgetDaysSinceCreation(budget) : 0;
        const isStalled = effectiveStatus !== 'aprovado' && effectiveStatus !== 'rejeitado';

        let followUpBadge = null;
        if (isStalled && days >= 6) {
            followUpBadge = (
                <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500 border border-rose-500/30 animate-pulse">
                    <Clock size={10} />
                    {days}d • Esfriando
                </span>
            );
        } else if (isStalled && days >= 3) {
            followUpBadge = (
                <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 border border-amber-500/30">
                    <Clock size={10} />
                    {days}d • Follow-up
                </span>
            );
        }

        let mainBadge = null;
        switch (effectiveStatus) {
            case "em_elaboracao":
                mainBadge = <Badge variant="secondary" className="bg-amber-500/15 text-amber-400 border border-amber-500/30 font-bold uppercase text-[9px] tracking-widest px-2.5 py-0.5">Em Elaboração</Badge>;
                break;
            case "enviado":
                mainBadge = <Badge variant="secondary" className="bg-sky-500/15 text-sky-400 border border-sky-500/30 font-bold uppercase text-[9px] tracking-widest px-2.5 py-0.5">Enviado</Badge>;
                break;
            case "aprovado":
                mainBadge = <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold uppercase text-[9px] tracking-widest px-2.5 py-0.5">Aprovado</Badge>;
                break;
            case "rejeitado":
                mainBadge = <Badge variant="secondary" className="bg-rose-500/15 text-rose-400 border border-rose-500/30 font-bold uppercase text-[9px] tracking-widest px-2.5 py-0.5">Rejeitado</Badge>;
                break;
            default:
                mainBadge = <Badge className="uppercase text-[9px] tracking-widest">{effectiveStatus}</Badge>;
        }

        return (
            <div className="flex flex-col sm:items-end items-start gap-1">
                {mainBadge}
                {followUpBadge}
            </div>
        );
    };

    const handleOpenWhatsAppFollowUp = (budget: any) => {
        const matchingClient = crmClientsList.find(c => 
            c.name.trim().toLowerCase() === budget.client_name.trim().toLowerCase()
        );
        const clientPhone = matchingClient?.phone || "";

        setWhatsAppBudget({
            clientName: budget.client_name,
            clientPhone: clientPhone,
            projectName: budget.project_name,
            totalValue: budget.total_value,
            deliveryDate: ""
        });
        setIsWhatsAppOpen(true);
    };

    const handleQuantityChange = (materialId: string, value: string) => {
        setRawQuantities(prev => ({ ...prev, [materialId]: value }));
        const normalized = value.replace(',', '.');
        const num = parseFloat(normalized) || 0;
        
        setQuantities(prev => ({
            ...prev,
            [materialId]: num
        }));

        if (value.trim() !== "" && num > 0) {
            setSelectedMaterialIds(prev => prev.includes(materialId) ? prev : [...prev, materialId]);
        }
    };

    const handleRemoveMaterial = (materialId: string) => {
        setSelectedMaterialIds(prev => prev.filter(id => id !== materialId));
        setQuantities(prev => {
            const copy = { ...prev };
            delete copy[materialId];
            return copy;
        });
        setRawQuantities(prev => {
            const copy = { ...prev };
            delete copy[materialId];
            return copy;
        });
        setCustomPrices(prev => {
            const copy = { ...prev };
            delete copy[materialId];
            return copy;
        });
        setRawPrices(prev => {
            const copy = { ...prev };
            delete copy[materialId];
            return copy;
        });
    };

    const handlePriceChange = (materialId: string, value: string) => {
        setRawPrices(prev => ({ ...prev, [materialId]: value }));
        const normalized = value.replace(',', '.');
        const num = parseFloat(normalized) || 0;
        
        setCustomPrices(prev => ({
            ...prev,
            [materialId]: num
        }));
    };

    const isCHM = (sup?: string) => {
        if (!sup) return false;
        const up = sup.toUpperCase();
        return up.includes("CHM") || up.includes("MORAIS") || up.includes("C HM") || up.includes("CED");
    };

    const isBRUTA = (sup?: string) => {
        if (!sup) return false;
        const up = sup.toUpperCase();
        return up.includes("BRUTA");
    };

    const [activeSupplierFilter, setActiveSupplierFilter] = useState<"TODOS" | "CHM" | "BRUTA" | "OUTROS">("TODOS");

    const filteredMaterialsForCatalog = useMemo(() => {
        if (!materialSearchTerm) return sortedMaterials;
        const search = materialSearchTerm.toLowerCase();
        return sortedMaterials.filter(m => 
            m.name.toLowerCase().includes(search) || 
            m.category.toLowerCase().includes(search) ||
            (m.supplier && m.supplier.toLowerCase().includes(search))
        );
    }, [sortedMaterials, materialSearchTerm]);

    const groupedBySupplier = useMemo(() => {
        const data: Record<string, Record<string, Material[]>> = {};

        filteredMaterialsForCatalog.forEach(m => {
            let supplierGroup = "Outros";
            if (isCHM(m.supplier)) supplierGroup = "CHM Morais / CED";
            else if (isBRUTA(m.supplier)) supplierGroup = "BRUTA";

            if (!data[supplierGroup]) data[supplierGroup] = {};
            if (!data[supplierGroup][m.category]) data[supplierGroup][m.category] = [];
            data[supplierGroup][m.category].push(m);
        });

        // Preferred order of suppliers & categories
        const SUPPLIER_ORDER = ["CHM Morais / CED", "BRUTA", "Outros"];
        const CATEGORY_ORDER = ["MDF", "FITAS", "ACABAMENTO", "ACESSORIOS", "FERRAGENS", "FIXACAO", "SUPRIMENTOS", "OUTROS", "SERVICOS"];

        const sortedData: Record<string, Record<string, Material[]>> = {};

        const supplierKeys = Object.keys(data).sort((a, b) => {
            const idxA = SUPPLIER_ORDER.indexOf(a);
            const idxB = SUPPLIER_ORDER.indexOf(b);
            if (idxA === -1 && idxB === -1) return a.localeCompare(b);
            if (idxA === -1) return 1;
            if (idxB === -1) return -1;
            return idxA - idxB;
        });

        supplierKeys.forEach(supplier => {
            sortedData[supplier] = {};
            const catKeys = Object.keys(data[supplier]).sort((a, b) => {
                const idxA = CATEGORY_ORDER.indexOf(a);
                const idxB = CATEGORY_ORDER.indexOf(b);
                if (idxA === -1 && idxB === -1) return a.localeCompare(b);
                if (idxA === -1) return 1;
                if (idxB === -1) return -1;
                return idxA - idxB;
            });
            catKeys.forEach(cat => {
                sortedData[supplier][cat] = data[supplier][cat];
            });
        });

        return sortedData; 
    }, [filteredMaterialsForCatalog]);

    const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>("TODAS");
    const [catalogTabSearch, setCatalogTabSearch] = useState<string>("");
    const [catalogTabSupplier, setCatalogTabSupplier] = useState<"TODOS" | "CHM" | "BRUTA" | "OUTROS">("TODOS");
    const [catalogTabCategory, setCatalogTabCategory] = useState<string>("TODAS");

    const filteredCatalogTabMaterials = useMemo(() => {
        const search = catalogTabSearch.trim().toLowerCase();
        return sortedMaterials.filter((m) => {
            if (catalogTabSupplier === "CHM" && !isCHM(m.supplier)) return false;
            if (catalogTabSupplier === "BRUTA" && !isBRUTA(m.supplier)) return false;
            if (catalogTabSupplier === "OUTROS" && (isCHM(m.supplier) || isBRUTA(m.supplier))) return false;
            if (catalogTabCategory !== "TODAS" && m.category !== catalogTabCategory) return false;
            if (!search) return true;
            return (
                m.name.toLowerCase().includes(search) ||
                m.category.toLowerCase().includes(search) ||
                (m.supplier && m.supplier.toLowerCase().includes(search))
            );
        });
    }, [sortedMaterials, catalogTabSearch, catalogTabSupplier, catalogTabCategory]);

    const breakEvenStats = useMemo(() => {
        const dailyCost = Number(formData.daily_fixed_cost) > 0 ? Number(formData.daily_fixed_cost) : 470;
        const monthlyFixedCost = dailyCost * 22;
        // Considerando ~45% de margem de contribuição média (após chapas/ferragens/imposto/comissão)
        const targetRevenue = Math.round(monthlyFixedCost / 0.45);
        const now = new Date();
        const curYear = now.getFullYear();
        const curMonth = now.getMonth();

        const approvedThisMonth = budgets.reduce((sum, b) => {
            if (b.status !== "aprovado") return sum;
            const closedStr = closedDateByBudgetId.get(b.id) || b.created_at;
            if (!closedStr) return sum;
            const clean = String(closedStr).split("T")[0];
            const parts = clean.split("-");
            if (parts.length === 3) {
                const y = parseInt(parts[0], 10);
                const m = parseInt(parts[1], 10) - 1;
                if (y === curYear && m === curMonth) {
                    return sum + (Number(b.total_value) || 0);
                }
            }
            return sum;
        }, 0);

        const pct = targetRevenue > 0 ? Math.min(100, Math.round((approvedThisMonth / targetRevenue) * 100)) : 0;
        return { dailyCost, monthlyFixedCost, targetRevenue, approvedThisMonth, pct };
    }, [formData.daily_fixed_cost, budgets, closedDateByBudgetId]);

    const allAvailableCategories = useMemo(() => {
        const cats = new Set<string>();
        Object.values(groupedBySupplier).forEach(supplierObj => {
            Object.keys(supplierObj).forEach(cat => cats.add(cat));
        });
        const CATEGORY_ORDER = ["MDF", "FITAS", "ACABAMENTO", "ACESSORIOS", "FERRAGENS", "FIXACAO", "SUPRIMENTOS", "OUTROS", "SERVICOS"];
        return Array.from(cats).sort((a, b) => {
            const idxA = CATEGORY_ORDER.indexOf(a);
            const idxB = CATEGORY_ORDER.indexOf(b);
            if (idxA === -1 && idxB === -1) return a.localeCompare(b);
            if (idxA === -1) return 1;
            if (idxB === -1) return -1;
            return idxA - idxB;
        });
    }, [groupedBySupplier]);

    const [openCategories, setOpenCategories] = useState<string[]>([]);

    // Automatically expand all visible categories when supplier or search changes, so no empty space is left
    useEffect(() => {
        const allCats = Object.values(groupedBySupplier).flatMap(c => Object.keys(c));
        setOpenCategories(Array.from(new Set(allCats)));
    }, [groupedBySupplier]);

    const getEffectiveQuantity = (id: string): number => {
        const numericQty = quantities[id];
        if (typeof numericQty === "number" && numericQty > 0) return numericQty;
        const raw = rawQuantities[id];
        if (raw !== undefined && String(raw).trim() !== "") {
            const parsed = parseFloat(String(raw).replace(",", "."));
            if (!isNaN(parsed) && parsed > 0) return parsed;
        }
        return 0;
    };

    const activeSelectedMaterialIds = useMemo(() => {
        const combined = new Set<string>(selectedMaterialIds);
        Object.entries(quantities).forEach(([id, qty]) => {
            if (qty > 0) combined.add(id);
        });
        Object.entries(rawQuantities).forEach(([id, raw]) => {
            const parsed = parseFloat(String(raw || "").replace(",", "."));
            if (!isNaN(parsed) && parsed > 0) combined.add(id);
        });
        return Array.from(combined);
    }, [selectedMaterialIds, quantities, rawQuantities]);

    const resetBudgetFormState = (clearDraft = false) => {
        setEditingBudgetId(null);
        setSelectedSaleId(null);
        setFormData(getDefaultBudgetFormData());
        setQuantities({});
        setRawQuantities({});
        setCustomPrices({});
        setRawPrices({});
        setSelectedMaterialIds([]);
        setIsClientSuggestionsOpen(false);
        if (clearDraft) {
            localStorage.removeItem('orcamento_new_draft');
        }
    };

    const calculateTotals = useMemo(() => {
        const categoryTotals: Record<string, number> = {};
        let materialCost = 0;
        
        activeSelectedMaterialIds.forEach(id => {
            const qty = getEffectiveQuantity(id);
            const material = allMaterials.find(m => m.id === id);
            if (material && qty > 0) {
                const unitPrice = customPrices[id] !== undefined ? customPrices[id] : material.unit_price;
                const itemTotal = unitPrice * qty;
                materialCost += itemTotal;
                categoryTotals[material.category] = (categoryTotals[material.category] || 0) + itemTotal;
            }
        });

        const fixedCost = formData.days_estimated * formData.daily_fixed_cost;
        const totalCostPower = materialCost + fixedCost;
        
        const totalAddonsPercent = formData.profit_margin + formData.commission + formData.tax;
        const baseValue = totalCostPower * (1 + (totalAddonsPercent / 100));
        const card10Value = baseValue * (1 + (formData.installment_fee / 100));
        const card21Value = baseValue * (1 + ((formData.installment_fee_21 || 18) / 100));

        return { materialCost, fixedCost, totalCostPower, baseValue, cardValue: card10Value, card10Value, card21Value, categoryTotals };
    }, [activeSelectedMaterialIds, quantities, rawQuantities, allMaterials, customPrices, formData.days_estimated, formData.daily_fixed_cost, formData.profit_margin, formData.commission, formData.tax, formData.installment_fee, formData.installment_fee_21]);

    const handleSaveBudget = async () => {
        if (isSavingBudget) return;

        if (!formData.client_name?.trim()) {
            toast.error("Por favor, informe o nome do cliente");
            return;
        }

        const budgetItems = activeSelectedMaterialIds
            .map(id => {
                const qty = getEffectiveQuantity(id);
                const material = allMaterials.find(m => m.id === id);
                if (!material) return null;
                const unitPrice = customPrices[id] !== undefined ? customPrices[id] : (material.unit_price || 0);
                return {
                    material_id: id,
                    quantity: qty,
                    unit_price_at_time: unitPrice,
                    total_price: unitPrice * qty
                };
            })
            .filter((item): item is { material_id: string; quantity: number; unit_price_at_time: number; total_price: number } => Boolean(item && item.quantity > 0));

        if (budgetItems.length === 0) {
            toast.error("Adicione quantidades a pelo menos um item");
            return;
        }

        setIsSavingBudget(true);
        try {
            let savedNotes = formData.notes || "";
            let childIdsTagToKeep = "";
            const currentOrc = editingBudgetId ? budgets.find(b => b.id === editingBudgetId) : null;
            if (currentOrc) {
                if (currentOrc.notes && currentOrc.notes.includes('<!--BJL_AMBIENTES:')) {
                    const match = currentOrc.notes.match(/<!--BJL_AMBIENTES:[\s\S]*?-->/);
                    if (match) {
                        savedNotes = `${savedNotes.trim()}\n\n${match[0]}`;
                    }
                }
                if (currentOrc.notes && currentOrc.notes.includes('<!--BJL_CHILD_IDS:')) {
                    const childMatch = currentOrc.notes.match(/<!--BJL_CHILD_IDS:[\s\S]*?-->/);
                    if (childMatch) {
                        childIdsTagToKeep = childMatch[0];
                    }
                }
            }

            const cardFeesTag = `<!--BJL_CARD_FEES:${JSON.stringify({ fee10: formData.installment_fee, fee21: formData.installment_fee_21 || 18 })}-->`;
            savedNotes = `${savedNotes.replace(/<!--BJL_CARD_FEES:[\s\S]*?-->/g, '').replace(/<!--BJL_CHILD_IDS:[\s\S]*?-->/g, '').trim()}\n\n${cardFeesTag}${childIdsTagToKeep ? `\n\n${childIdsTagToKeep}` : ''}`;

            const cleanedProjectName = (formData.project_name || "")
                .replace(/^(?:Orçamento:\s*)+/i, "")
                .trim() || "Móveis Planejados";

            const budgetData: any = {
                client_name: formData.client_name.trim(),
                project_name: cleanedProjectName,
                days_estimated: formData.days_estimated,
                markup_factor: (formData.profit_margin + formData.commission + formData.tax) / 100 + 1,
                card_fee_percent: formData.installment_fee,
                card_fee_percent_10: formData.installment_fee,
                card_fee_percent_21: formData.installment_fee_21 || 18,
                total_cost: calculateTotals.totalCostPower,
                total_value: calculateTotals.baseValue,
                notes: savedNotes,
                status: currentOrc?.status || 'em_elaboracao',
                sale_id: selectedSaleId,
            };

            const wasNewBudget = !editingBudgetId;
            if (editingBudgetId) {
                budgetData.id = editingBudgetId;
            }

            const saved = await saveBudget(budgetData, budgetItems);

            if (saved) {
                if (wasNewBudget) {
                    setActiveTab("orcamentos");
                    const savedYear = saved.created_at
                        ? new Date(saved.created_at).getFullYear().toString()
                        : new Date().getFullYear().toString();
                    setSelectedYear(savedYear);
                    if (followUpFilter === 'aprovado' || followUpFilter === 'followup_due') {
                        setFollowUpFilter('all');
                    }
                    if (searchTerm.trim() && !budgetData.client_name.toLowerCase().includes(searchTerm.toLowerCase().trim()) && !cleanedProjectName.toLowerCase().includes(searchTerm.toLowerCase().trim())) {
                        setSearchTerm("");
                    }
                }
                setIsDialogOpen(false);
                resetBudgetFormState(true);
            }
        } finally {
            setIsSavingBudget(false);
        }
    };

    const handleEditBudget = (budget: any) => {
        setEditingBudgetId(budget.id);
        const cleanNotes = (budget.notes || "")
            .replace(/<!--BJL_AMBIENTES:[\s\S]*?-->/g, '')
            .replace(/<!--BJL_CARD_FEES:[\s\S]*?-->/g, '')
            .replace(/<!--BJL_CHILD_IDS:[\s\S]*?-->/g, '')
            .trim();
        const rawFee10 = budget.card_fee_percent_10 || (budget.card_fee_percent === 18 ? 11 : budget.card_fee_percent);
        const resolvedFee10 = (rawFee10 !== undefined && rawFee10 !== null) ? Number(rawFee10) : 11;
        const resolvedFee21 = Number(budget.card_fee_percent_21) || 18;
        setFormData({
            client_name: budget.client_name,
            project_name: budget.project_name,
            days_estimated: budget.days_estimated,
            daily_fixed_cost: 470,
            profit_margin: Math.round(((budget.markup_factor - 1) * 100 - 7) * 100) / 100,
            commission: 3,
            tax: 4,
            installment_fee: resolvedFee10,
            installment_fee_21: resolvedFee21,
            notes: cleanNotes
        });

        // Load quantities, raw quantities, custom prices, and selectedMaterialIds from budget_items
        const newQuantities: Record<string, number> = {};
        const newRawQuantities: Record<string, string> = {};
        const newCustomPrices: Record<string, number> = {};
        const newRawPrices: Record<string, string> = {};
        const newSelectedIds: string[] = [];
        
        if (budget.budget_items) {
            budget.budget_items.forEach((item: any) => {
                if (item.quantity > 0) {
                    newSelectedIds.push(item.material_id);
                    newQuantities[item.material_id] = item.quantity;
                    newRawQuantities[item.material_id] = String(item.quantity);
                    newCustomPrices[item.material_id] = item.unit_price_at_time;
                    newRawPrices[item.material_id] = String(item.unit_price_at_time);
                }
            });
        }

        setQuantities(newQuantities);
        setRawQuantities(newRawQuantities);
        setCustomPrices(newCustomPrices);
        setRawPrices(newRawPrices);
        setSelectedMaterialIds(newSelectedIds);
        setIsDialogOpen(true);
    };

    // Auto-save & restore unsubmitted draft for new budgets
    useEffect(() => {
        if (isDialogOpen && !editingBudgetId) {
            // Não sobrescrever se o modal já foi aberto pré-preenchido via CRM ou Medição Tablet
            if (formData.client_name || Object.keys(quantities).length > 0 || selectedMaterialIds.length > 0) {
                return;
            }
            const draft = localStorage.getItem('orcamento_new_draft');
            if (draft) {
                try {
                    const parsed = JSON.parse(draft);
                    const restoredQuantities: Record<string, number> = { ...(parsed?.quantities || {}) };
                    const restoredRawQuantities: Record<string, string> = { ...(parsed?.rawQuantities || {}) };
                    Object.entries(restoredRawQuantities).forEach(([id, rawVal]) => {
                        if (!restoredQuantities[id]) {
                            const num = parseFloat(String(rawVal || "").replace(",", "."));
                            if (!isNaN(num) && num > 0) restoredQuantities[id] = num;
                        }
                    });
                    const restoredIds = Array.from(new Set([
                        ...(Array.isArray(parsed?.selectedMaterialIds) ? parsed.selectedMaterialIds : []),
                        ...Object.entries(restoredQuantities).filter(([, q]) => q > 0).map(([id]) => id),
                    ]));

                    if (parsed && (parsed.formData?.client_name || restoredIds.length > 0)) {
                        setFormData({ ...getDefaultBudgetFormData(), ...(parsed.formData || {}) });
                        setQuantities(restoredQuantities);
                        setRawQuantities(restoredRawQuantities);
                        setCustomPrices(parsed.customPrices || {});
                        setRawPrices(parsed.rawPrices || {});
                        setSelectedMaterialIds(restoredIds);
                    }
                } catch (e) {
                    console.error("Error restoring budget draft", e);
                }
            }
        }
    }, [isDialogOpen, editingBudgetId]);

    useEffect(() => {
        if (isDialogOpen && !editingBudgetId) {
            const hasContent = Boolean(
                formData.client_name?.trim() ||
                formData.project_name?.trim() ||
                activeSelectedMaterialIds.length > 0
            );
            if (!hasContent) return;
            const draftData = {
                formData,
                quantities,
                rawQuantities,
                customPrices,
                rawPrices,
                selectedMaterialIds: activeSelectedMaterialIds
            };
            localStorage.setItem('orcamento_new_draft', JSON.stringify(draftData));
        }
    }, [isDialogOpen, editingBudgetId, formData, quantities, rawQuantities, customPrices, rawPrices, activeSelectedMaterialIds]);

    const handleDiscardDraft = () => {
        resetBudgetFormState(true);
        setIsDialogOpen(false);
    };

    const handleApproveSingleChildInFolder = async (child: any, parentFolder?: any) => {
        const ok = await convertToWeeklyOrders(child);
        if (ok) {
            if (parentFolder && parentFolder.childBudgets?.length > 0) {
                const otherUnapproved = parentFolder.childBudgets.filter(
                    (c: any) => c.id !== child.id && c.status !== 'aprovado'
                );
                if (otherUnapproved.length === 0) {
                    await supabase.from('budgets').update({ status: 'aprovado' }).eq('id', parentFolder.id);
                }
            }
            refreshBudgets();
            const pseudoSale: Sale = {
                id: child.id,
                clientName: child.client_name,
                clientPhone: "",
                clientEmail: "",
                product: child.project_name || "Móveis Planejados",
                quantity: 1,
                unitPrice: child.total_value,
                totalValue: child.total_value,
                status: "fechado",
                contactDate: getLocalDateISO(),
                expectedCloseDate: getLocalDateISO(),
                closedDate: getLocalDateISO(),
                notes: child.notes || "",
                createdAt: child.created_at,
                budget_id: child.id
            };
            setClosedWorkflowSale(pseudoSale);
            setIsClosedWorkflowOpen(true);
            toast.success(`Ambiente "${child.project_name}" fechado! A lista de materiais da pasta agora exibe apenas o que precisa comprar para ele.`);
        }
    };

    const handleCancelSingleChildInFolder = async (child: any, parentFolder?: any) => {
        await cancelBudgetApproval(child);
        if (parentFolder && parentFolder.status === 'aprovado') {
            await supabase.from('budgets').update({ status: 'em_elaboracao' }).eq('id', parentFolder.id);
        }
        refreshBudgets();
    };

    const handleApproveBudgetWithWorkflow = async (orc: any) => {
        const budgetWithConsolidated = {
            ...orc,
            budget_items: (orc.consolidatedBudgetItems && orc.consolidatedBudgetItems.length > 0)
                ? orc.consolidatedBudgetItems
                : orc.budget_items
        };
        const ok = await convertToWeeklyOrders(budgetWithConsolidated);
        if (ok) {
            // Se for uma pasta unificada, sincroniza o status dos orçamentos individuais de dentro da pasta
            if (orc.childBudgets && orc.childBudgets.length > 0) {
                for (const child of orc.childBudgets) {
                    await supabase.from('budgets').update({ status: 'aprovado' }).eq('id', child.id);
                }
                refreshBudgets();
            }
            const pseudoSale: Sale = {
                id: orc.id,
                clientName: orc.client_name,
                clientPhone: "",
                clientEmail: "",
                product: orc.project_name || "Móveis Planejados",
                quantity: 1,
                unitPrice: orc.total_value,
                totalValue: orc.total_value,
                status: "fechado",
                contactDate: getLocalDateISO(),
                expectedCloseDate: getLocalDateISO(),
                closedDate: getLocalDateISO(),
                notes: orc.notes || "",
                createdAt: orc.created_at,
                budget_id: orc.id
            };
            setClosedWorkflowSale(pseudoSale);
            setIsClosedWorkflowOpen(true);
        }
    };

    const handleSaveFromPrintView = async (
        updatedBudget: any, 
        itemsToSave: any[], 
        adjustmentMode: 'days' | 'commission' | 'service_item' | 'none' = 'none',
        extraData?: any
    ) => {
        if (!allMaterials || allMaterials.length === 0) {
            toast.error("Capacidade técnica não detectada (Catálogo vazio)");
            return;
        }

        try {
            const newTargetValue = Number(extraData?.newTargetValue) || Number(updatedBudget.total_value) || 0;
            const ambientes = extraData?.ambientes || [];
            const paymentTerms = extraData?.paymentTerms || updatedBudget.notes || "";
            
            // Preserva BJL_CARD_FEES e BJL_CHILD_IDS se existirem no orçamento
            let cardFeesTag = "";
            let childIdsTag = "";
            if (updatedBudget.notes && typeof updatedBudget.notes === 'string') {
                if (updatedBudget.notes.includes('<!--BJL_CARD_FEES:')) {
                    const match = updatedBudget.notes.match(/<!--BJL_CARD_FEES:[\s\S]*?-->/);
                    if (match) cardFeesTag = match[0];
                }
                if (updatedBudget.notes.includes('<!--BJL_CHILD_IDS:')) {
                    const matchChild = updatedBudget.notes.match(/<!--BJL_CHILD_IDS:[\s\S]*?-->/);
                    if (matchChild) childIdsTag = matchChild[0];
                }
            }
            // Limpa notas de comentários de metadados antigos e anexa ambientes atualizados
            const cleanNotes = paymentTerms
                .replace(/<!--BJL_AMBIENTES:[\s\S]*?-->/g, '')
                .replace(/<!--BJL_CARD_FEES:[\s\S]*?-->/g, '')
                .replace(/<!--BJL_CHILD_IDS:[\s\S]*?-->/g, '')
                .trim();
            let notesWithAmbientes = ambientes.length > 0 
                ? `${cleanNotes}\n\n<!--BJL_AMBIENTES:${JSON.stringify(ambientes)}-->` 
                : cleanNotes;
            if (cardFeesTag) {
                notesWithAmbientes = `${notesWithAmbientes}\n\n${cardFeesTag}`;
            }
            if (childIdsTag) {
                notesWithAmbientes = `${notesWithAmbientes}\n\n${childIdsTag}`;
            }

            // 1. PRESERVAÇÃO TOTAL DOS MATERIAIS ORIGINAIS (MDF, ferragens, fitas, parafusos, etc.)
            let finalItems = (itemsToSave || []).map((item: any) => ({
                material_id: item.material_id,
                quantity: Number(item.quantity) || 0,
                unit_price_at_time: Number(item.unit_price_at_time) || 0,
                total_price: Number(item.total_price) || 0,
                custom_description: item.custom_description || item.budget_materials?.name || null
            }));

            // Custo de materiais (desconsiderando categoria SERVICOS para os cálculos de mão de obra)
            const materialCost = finalItems
                .filter(item => {
                    const mat = allMaterials.find(m => m.id === item.material_id);
                    return mat?.category !== 'SERVICOS';
                })
                .reduce((acc, item) => acc + item.total_price, 0);

            const dailyCost = 470;
            let finalDays = Number(updatedBudget.days_estimated) || 1;
            let finalMarkup = Number(updatedBudget.markup_factor) || 1.22;
            let finalTotalCost = Number(updatedBudget.total_cost) || (materialCost + (finalDays * dailyCost));

            if (adjustmentMode === 'days') {
                // Opção 1: Aumentar nos dias de serviço / produção
                const targetTotalCost = newTargetValue / finalMarkup;
                const targetFixedCost = Math.max(0, targetTotalCost - materialCost);
                finalDays = Math.max(1, Math.round(targetFixedCost / dailyCost));
                finalTotalCost = materialCost + (finalDays * dailyCost);
                finalMarkup = finalTotalCost > 0 ? (newTargetValue / finalTotalCost) : finalMarkup;
            } else if (adjustmentMode === 'commission') {
                // Opção 2: Aumentar na comissão / margem
                finalTotalCost = materialCost + (finalDays * dailyCost);
                finalMarkup = finalTotalCost > 0 ? (newTargetValue / finalTotalCost) : finalMarkup;
            } else if (adjustmentMode === 'service_item') {
                // Opção 3: Mudar o valor do serviço na lista de materiais
                const targetTotalCost = newTargetValue / finalMarkup;
                const currentFixedCost = finalDays * dailyCost;
                const neededServiceCost = Math.max(0, targetTotalCost - materialCost - currentFixedCost);

                const serviceMaterial = allMaterials.find(m => 
                    m.id === '80b2903e-4634-4b84-90f4-7edc0b761df9' ||
                    m.name.toLowerCase().includes('mão de obra') ||
                    m.name.toLowerCase().includes('mao de obra') ||
                    m.category === 'SERVICOS'
                ) || allMaterials[0];

                const existingServiceIndex = finalItems.findIndex(i => {
                    const mat = allMaterials.find(m => m.id === i.material_id);
                    return mat?.category === 'SERVICOS' || (i.custom_description && i.custom_description.toLowerCase().includes('serviço'));
                });

                if (existingServiceIndex >= 0) {
                    finalItems[existingServiceIndex].unit_price_at_time = neededServiceCost;
                    finalItems[existingServiceIndex].total_price = neededServiceCost;
                    finalItems[existingServiceIndex].quantity = 1;
                } else if (neededServiceCost > 0) {
                    finalItems.push({
                        material_id: serviceMaterial.id,
                        quantity: 1,
                        unit_price_at_time: neededServiceCost,
                        total_price: neededServiceCost,
                        custom_description: "Mão de Obra e Serviços de Produção"
                    });
                }

                finalTotalCost = materialCost + neededServiceCost + currentFixedCost;
                finalMarkup = finalTotalCost > 0 ? (newTargetValue / finalTotalCost) : finalMarkup;
            } else {
                // Modo 'none' (sem alteração de preço, apenas texto ou ambientes)
                finalTotalCost = materialCost + (finalDays * dailyCost);
            }

            // Fallback de segurança apenas para orçamentos que venham completamente vazios
            if (finalItems.length === 0) {
                const defaultMat = allMaterials.find(m => m.category === 'SERVICOS') || allMaterials[0];
                finalItems.push({
                    material_id: defaultMat.id,
                    quantity: 1,
                    unit_price_at_time: newTargetValue,
                    total_price: newTargetValue,
                    custom_description: updatedBudget.project_name || "Móveis Planejados"
                });
            }

            const budgetToSave = {
                ...updatedBudget,
                days_estimated: finalDays,
                markup_factor: finalMarkup,
                total_cost: finalTotalCost,
                total_value: newTargetValue,
                notes: notesWithAmbientes
            };

            const result = await saveBudget(budgetToSave, finalItems);
            if (result) {
                toast.success("Orçamento atualizado com sucesso! Materiais 100% preservados.");
                setPrintingBudget(null);
                refreshBudgets();
            }
        } catch (err: any) {
            console.error("Erro ao salvar do print view:", err);
            toast.error("Erro ao atualizar orçamento: " + (err?.message || ""));
        }
    };

    return (
        <div className="flex flex-col gap-8 min-h-screen animate-in fade-in duration-1000 pb-20">
            <ModuleHeader
                badge="ORC.ENGINE // PROJETOS & VALOR"
                statusLabel={`${budgets.length} Orçamentos Registrados`}
                title="Orçamentos &"
                highlight="Engenharia"
                subtitle="Levantamento de chapas e ferragens, propostas em pastas unificadas por cliente e precificação sob medida."
                art={<AnimatedBlueprintBoard size="md" className="w-20 h-16" />}
                actions={
                    <div className="flex flex-wrap items-center gap-3">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                window.dispatchEvent(
                                    new CustomEvent("open-bjl-partner-ai", {
                                        detail: {
                                            prompt: "Sócio, analise nossos últimos orçamentos: quais estão pendentes para fecharmos, qual o valor na mesa e como estão nossas margens de lucro?",
                                        },
                                    })
                                );
                            }}
                            className="h-11 px-5 rounded-2xl bg-gradient-to-r from-amber-500/20 to-amber-600/10 border border-amber-500/40 text-amber-300 hover:bg-amber-500 hover:text-black transition-all group shadow-[0_0_20px_rgba(245,158,11,0.15)]"
                        >
                            <Sparkles className="mr-2 h-4 w-4 text-amber-400 group-hover:text-black transition-colors" />
                            <span className="font-black text-[11px] uppercase tracking-widest">
                                Sócio IA • Orçamentos
                            </span>
                        </Button>

                        <Button 
                            variant="ghost" 
                            onClick={() => setActiveTab(activeTab === "materiais" ? "orcamentos" : "materiais")} 
                            className="h-11 px-6 rounded-2xl executive-card border-metallic hover:bg-primary/10 hover:text-primary transition-all group overflow-hidden relative"
                        >
                            {activeTab === "materiais" ? <HistoryIcon className="mr-2.5 h-4 w-4 group-hover:rotate-180 transition-transform duration-500" /> : <Settings2 className="mr-2.5 h-4 w-4 group-hover:rotate-90 transition-transform duration-500" />}
                            <span className="font-black text-[11px] uppercase tracking-widest">
                                {activeTab === "materiais" ? "Histórico de Propostas" : "Tabela de Preços"}
                            </span>
                        </Button>

                        <Button
                            onClick={() => {
                                resetBudgetFormState(false);
                                setIsDialogOpen(true);
                            }}
                            className="h-11 px-7 rounded-2xl bg-primary text-primary-foreground font-black uppercase tracking-widest text-xs shadow-[0_0_30px_rgba(var(--primary),0.3)] hover:shadow-[0_0_50px_rgba(var(--primary),0.5)] transition-all group hover:scale-105 active:scale-95"
                        >
                            <Plus className="mr-2 h-4 w-4 group-hover:rotate-90 transition-transform duration-500" />
                            Novo Levantamento
                        </Button>
                    </div>
                }
            />

            <Dialog open={isDialogOpen} onOpenChange={(open) => {
                setIsDialogOpen(open);
                if (!open) {
                    resetBudgetFormState(false);
                }
            }}>
                        <DialogContent className="w-[98vw] sm:w-[95vw] sm:max-w-[1350px] max-w-[1350px] h-[95vh] sm:h-[92vh] max-h-[95vh] sm:max-h-[92vh] border-none shadow-2xl rounded-2xl sm:rounded-[2.5rem] overflow-hidden p-0 flex flex-col">
                            <div className="bg-primary p-4 sm:p-8 text-primary-foreground relative shrink-0">
                                <div className="absolute top-0 right-0 p-4 opacity-10">
                                    <Calculator size={140} />
                                </div>
                                <div className="relative z-10 flex justify-between items-end gap-2">
                                    <div>
                                        <h3 className="text-lg sm:text-3xl font-black uppercase tracking-tighter">
                                            {editingBudgetId ? "Ajustar Orçamento" : "Levantamento de Materiais"}
                                        </h3>
                                        <p className="text-[9px] sm:text-[10px] opacity-80 font-black uppercase tracking-[0.2em] mt-1 sm:mt-2">
                                            {editingBudgetId ? "Refinando os valores para o fechamento" : "Checklist inteligente para não esquecer nenhum detalhe do projeto"}
                                        </p>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <p className="text-[9px] sm:text-[10px] font-black uppercase opacity-60 tracking-widest">Valor Sugerido</p>
                                        <p className="text-xl sm:text-4xl font-black tracking-tighter">{formatCurrency(calculateTotals.cardValue)}</p>
                                    </div>
                                </div>
                            </div>
                            <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
                                <div className="w-full md:w-80 border-b md:border-b-0 md:border-r border-white/10 p-4 sm:p-8 space-y-4 sm:space-y-8 bg-black/25 backdrop-blur-sm overflow-y-auto max-h-[32vh] md:max-h-full shrink-0">
                                    <div className="space-y-4">
                                        <h4 className="font-black text-[10px] uppercase tracking-widest text-primary flex items-center gap-2">
                                            <AlertCircle className="h-3 w-3" /> Identificação
                                        </h4>
                                        <div className="space-y-2 relative">
                                            <div className="flex items-center justify-between">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                                                    Cliente (CRM / Base)
                                                </Label>
                                                {selectedSaleId ? (
                                                    <span className="text-[8px] font-bold text-emerald-400 flex items-center gap-1 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                                                        <Check className="h-2.5 w-2.5" /> Vinculado ao CRM
                                                    </span>
                                                ) : (
                                                    <span className="text-[8px] text-muted-foreground font-mono">
                                                        Lead ou Novo
                                                    </span>
                                                )}
                                            </div>
                                            <div className="relative">
                                                <Input
                                                    value={formData.client_name}
                                                    onFocus={() => setIsClientSuggestionsOpen(true)}
                                                    onChange={e => {
                                                        setFormData({ ...formData, client_name: e.target.value });
                                                        setIsClientSuggestionsOpen(true);
                                                    }}
                                                    placeholder="Digite o nome ou selecione do CRM..."
                                                    className="rounded-xl h-12 bg-white/5 border-white/10 text-white font-bold focus:bg-white/10 transition-all pr-8"
                                                />
                                                {formData.client_name && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setFormData({ ...formData, client_name: "" });
                                                            setSelectedSaleId(null);
                                                        }}
                                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-white p-1"
                                                    >
                                                        <X className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </div>

                                            {isClientSuggestionsOpen && filteredCrmClients.length > 0 && (
                                                <div className="absolute top-full left-0 right-0 z-50 mt-1 max-h-52 overflow-y-auto bg-slate-900/95 border border-white/15 rounded-xl shadow-2xl p-1.5 space-y-1 backdrop-blur-xl custom-scrollbar">
                                                    <div className="flex items-center justify-between px-2 py-1 text-[8px] font-black uppercase tracking-widest text-muted-foreground border-b border-white/5">
                                                        <span>Clientes / Leads do CRM</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setIsClientSuggestionsOpen(false)}
                                                            className="text-white/40 hover:text-white"
                                                        >
                                                            Fechar
                                                        </button>
                                                    </div>
                                                    {filteredCrmClients.map(c => (
                                                        <button
                                                            key={c.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setFormData(prev => ({
                                                                    ...prev,
                                                                    client_name: c.name,
                                                                    project_name: (!prev.project_name || prev.project_name === "Móveis Planejados") && c.product ? c.product : prev.project_name
                                                                }));
                                                                if (c.type === 'lead') {
                                                                    setSelectedSaleId(c.id);
                                                                } else {
                                                                    setSelectedSaleId(null);
                                                                }
                                                                setIsClientSuggestionsOpen(false);
                                                                toast.success(`Cliente ${c.name} selecionado!`);
                                                            }}
                                                            className="w-full text-left p-2 rounded-lg hover:bg-white/10 transition-colors flex items-center justify-between text-xs group"
                                                        >
                                                            <div className="truncate pr-2">
                                                                <p className="font-bold text-white text-xs group-hover:text-primary transition-colors truncate">{c.name}</p>
                                                                <p className="text-[10px] text-muted-foreground truncate">
                                                                    {c.phone || "Sem fone"} {c.product ? `• ${c.product}` : ""}
                                                                </p>
                                                            </div>
                                                            <span className={cn(
                                                                "text-[8px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0",
                                                                c.type === 'lead' ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                                            )}>
                                                                {c.type === 'lead' ? (c.status || "Lead CRM") : "Cliente BJL"}
                                                            </span>
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                        <div className="space-y-2">
                                            <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Ambiente/Projeto</Label>
                                            <Input value={formData.project_name} onChange={e => setFormData({ ...formData, project_name: e.target.value })} placeholder="Ex: Cozinha Gourmet" className="rounded-xl h-12 bg-white/5 border-white/10 text-white font-bold focus:bg-white/10 transition-all" />
                                        </div>
                                    </div>

                                    <div className="space-y-4 pt-4">
                                        <h4 className="font-black text-[10px] uppercase tracking-widest text-primary flex items-center gap-2">
                                            <DollarSign className="h-3 w-3" /> Custos de Produção
                                        </h4>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div className="space-y-2">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Dias</Label>
                                                <Input type="number" value={formData.days_estimated} onChange={e => setFormData({ ...formData, days_estimated: parseInt(e.target.value) || 0 })} className="h-10 rounded-xl bg-white/5 border-white/10 font-bold text-white focus:bg-white/10 transition-all" />
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Valor/Dia</Label>
                                                <Input type="number" value={formData.daily_fixed_cost} onChange={e => setFormData({ ...formData, daily_fixed_cost: parseFloat(e.target.value) || 0 })} className="h-10 rounded-xl bg-white/5 border-white/10 font-bold text-white focus:bg-white/10 transition-all" />
                                            </div>
                                        </div>
                                        <h4 className="font-black text-[10px] uppercase tracking-widest text-primary flex items-center gap-2">
                                            <DollarSign className="h-3 w-3" /> Precificação
                                        </h4>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div className="space-y-2">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Lucro (%)</Label>
                                                <Input type="number" value={formData.profit_margin} onChange={e => setFormData({ ...formData, profit_margin: parseFloat(e.target.value) || 0 })} className="h-10 rounded-xl bg-white/5 border-white/10 font-bold text-emerald-400 focus:bg-white/10 transition-all" />
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Comissão (%)</Label>
                                                <Input type="number" value={formData.commission} onChange={e => setFormData({ ...formData, commission: parseFloat(e.target.value) || 0 })} className="h-10 rounded-xl bg-white/5 border-white/10 font-bold text-amber-400 focus:bg-white/10 transition-all" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2">
                                            <div className="space-y-2">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Imposto (%)</Label>
                                                <Input type="number" value={formData.tax} onChange={e => setFormData({ ...formData, tax: parseFloat(e.target.value) || 0 })} className="h-10 rounded-xl bg-white/5 border-white/10 font-bold text-white focus:bg-white/10 transition-all" />
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Cartão 10x (%)</Label>
                                                <Input type="number" value={formData.installment_fee} onChange={e => setFormData({ ...formData, installment_fee: parseFloat(e.target.value) || 0 })} className="h-10 rounded-xl bg-white/5 border-white/10 font-bold text-amber-400 focus:bg-white/10 transition-all" />
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400">Cartão 21x (%)</Label>
                                                <Input type="number" value={formData.installment_fee_21} onChange={e => setFormData({ ...formData, installment_fee_21: parseFloat(e.target.value) || 0 })} className="h-10 rounded-xl bg-white/5 border-white/10 font-bold text-primary focus:bg-white/10 transition-all" />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="p-5 glass-panel-pro rounded-3xl space-y-3 border border-white/10 mt-auto">
                                        <div className="flex justify-between text-[10px] font-semibold text-muted-foreground">
                                            <span>Custo Base (Mat + Operac)</span>
                                            <span className="font-mono text-foreground font-bold">{formatCurrency(calculateTotals.totalCostPower)}</span>
                                        </div>
                                        <div className="flex justify-between text-[10px] font-semibold text-muted-foreground">
                                            <span>Valor À Vista Sugerido</span>
                                            <span className="font-mono text-primary font-bold">{formatCurrency(calculateTotals.baseValue)}</span>
                                        </div>

                                        {/* Régua de Lucro e Margem */}
                                        <div className="pt-2 border-t border-white/10 space-y-1.5">
                                            <div className="flex justify-between items-center text-[10px]">
                                                <span className="font-bold uppercase tracking-wider text-[9px] text-muted-foreground">Margem Comercial</span>
                                                <span className={cn(
                                                    "font-bold px-2 py-0.5 rounded-full text-[9px] border",
                                                    formData.profit_margin >= 25 
                                                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" 
                                                        : formData.profit_margin >= 15
                                                        ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                                                        : "bg-rose-500/10 text-rose-400 border-rose-500/20"
                                                )}>
                                                    {formData.profit_margin}% {formData.profit_margin >= 25 ? '• Excelente' : formData.profit_margin >= 15 ? '• Saudável' : '• Alerta'}
                                                </span>
                                            </div>
                                            <div className="w-full bg-secondary h-2 rounded-full overflow-hidden p-[1px]">
                                                <div 
                                                    className={cn(
                                                        "h-full rounded-full transition-all duration-500",
                                                        formData.profit_margin >= 25 
                                                            ? "bg-gradient-to-r from-emerald-500 to-teal-400 shadow-[0_0_8px_rgba(16,185,129,0.5)]" 
                                                            : formData.profit_margin >= 15
                                                            ? "bg-gradient-to-r from-amber-500 to-yellow-400 shadow-[0_0_8px_rgba(245,158,11,0.5)]"
                                                            : "bg-gradient-to-r from-rose-500 to-red-400 shadow-[0_0_8px_rgba(244,63,94,0.5)]"
                                                    )}
                                                    style={{ width: `${Math.min(Math.max((formData.profit_margin / 40) * 100, 5), 100)}%` }}
                                                />
                                            </div>
                                        </div>
                                    </div>
                            </div>

                            <div className="flex-1 overflow-y-auto min-h-0 bg-card p-4 sm:p-8 custom-scrollbar">
                                <div className="space-y-6">
                                        {activeSelectedMaterialIds.length > 0 && (
                                            <div className="mb-8 p-6 bg-primary/5 border-2 border-primary/20 rounded-[2rem] shadow-sm animate-in fade-in slide-in-from-top-4 duration-500">
                                                <div className="flex items-center gap-3 mb-6">
                                                    <div className="h-2 w-2 bg-primary rounded-full animate-pulse" />
                                                    <h4 className="font-black uppercase text-sm tracking-widest text-primary">Preenchimento (Itens do Projeto)</h4>
                                                </div>
                                                <div className="space-y-3">
                                                    {activeSelectedMaterialIds.map((id) => {
                                                        const item = allMaterials.find(m => m.id === id);
                                                        if (!item) return null;
                                                        const qtyNum = getEffectiveQuantity(id);
                                                        const qtyStr = rawQuantities[id] !== undefined ? rawQuantities[id] : (qtyNum ? String(qtyNum) : "");
                                                        const currentPrice = customPrices[id] !== undefined ? customPrices[id] : item.unit_price;
                                                        const priceStr = rawPrices[id] !== undefined ? rawPrices[id] : String(currentPrice);

                                                        return (
                                                            <div key={`selected-${id}`} className="flex flex-col md:flex-row md:items-center justify-between p-4 bg-slate-100 dark:bg-white/5 rounded-2xl border border-slate-200 dark:border-white/5 shadow-sm hover:border-primary/30 transition-all gap-4">
                                                                <div className="flex flex-col">
                                                                    <span className="text-[12px] font-black uppercase tracking-tight text-slate-900 dark:text-white">{item.name}</span>
                                                                    <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">{item.category} • {item.unit}</span>
                                                                </div>
                                                                <div className="flex flex-wrap items-center gap-4">
                                                                    <div className="flex flex-col gap-1">
                                                                        <Label className="text-[8px] font-black uppercase text-slate-400 ml-1">Quantidade</Label>
                                                                        <Input
                                                                            type="number"
                                                                            className="w-20 h-10 rounded-xl text-center font-black text-xs border-slate-200 focus:ring-primary/20"
                                                                            value={qtyStr}
                                                                            onChange={(e) => handleQuantityChange(id, e.target.value)}
                                                                        />
                                                                    </div>
                                                                    <div className="flex flex-col gap-1">
                                                                        <Label className="text-[8px] font-black uppercase text-slate-400 ml-1">Preço Unitário (R$)</Label>
                                                                        <Input
                                                                            type="number"
                                                                            className="w-28 h-10 rounded-xl text-center font-black text-xs border-slate-200 focus:ring-primary/20 text-primary"
                                                                            value={priceStr}
                                                                            onChange={(e) => handlePriceChange(id, e.target.value)}
                                                                        />
                                                                    </div>
                                                                    <div className="flex flex-col gap-1 items-end min-w-[100px]">
                                                                        <Label className="text-[8px] font-black uppercase text-slate-500 mr-1">Subtotal</Label>
                                                                        <span className="text-sm font-black text-slate-900 dark:text-white">{formatCurrency(currentPrice * qtyNum)}</span>
                                                                    </div>
                                                                    <Button 
                                                                        variant="ghost" 
                                                                        size="icon" 
                                                                        className="h-10 w-10 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-xl"
                                                                        onClick={() => handleRemoveMaterial(id)}
                                                                    >
                                                                        <Trash2 className="h-4 w-4" />
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                                            <div className="flex items-center gap-2">
                                                <div className="h-8 w-1 bg-primary rounded-full" />
                                                <h4 className="font-black uppercase text-sm tracking-widest text-foreground">Catálogo Geral (Explorar)</h4>
                                            </div>

                                            <div className="flex flex-1 sm:max-w-xs relative">
                                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                <Input
                                                    value={materialSearchTerm}
                                                    onChange={e => setMaterialSearchTerm(e.target.value)}
                                                    placeholder="Buscar material..."
                                                    className="pl-9 h-10 rounded-xl bg-white/5 border-white/10 text-white font-bold placeholder:text-slate-500 focus:bg-white/10 transition-all text-xs"
                                                />
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2">
                                                <div className="flex bg-white/5 p-1 rounded-xl border border-white/5 gap-1">
                                                    {["TODOS", "CHM", "BRUTA", "OUTROS"].map(filter => (
                                                        <button
                                                            key={filter}
                                                            onClick={() => setActiveSupplierFilter(filter as any)}
                                                            className={cn(
                                                                "px-3 py-1.5 rounded-lg font-black text-[10px] tracking-widest transition-all",
                                                                activeSupplierFilter === filter 
                                                                    ? "bg-primary text-primary-foreground shadow-lg" 
                                                                    : "text-slate-400 hover:bg-white/5"
                                                            )}
                                                        >
                                                            {filter}
                                                        </button>
                                                    ))}
                                                </div>

                                                <div className="flex items-center gap-1.5">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => {
                                                            const allCats = Object.values(groupedBySupplier).flatMap(c => Object.keys(c));
                                                            setOpenCategories(Array.from(new Set(allCats)));
                                                        }}
                                                        className="h-8 px-2.5 text-[9px] font-black uppercase tracking-wider rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/5"
                                                        title="Expandir todas as categorias"
                                                    >
                                                        Expandir Tudo
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => setOpenCategories([])}
                                                        className="h-8 px-2.5 text-[9px] font-black uppercase tracking-wider rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 border border-white/5"
                                                        title="Recolher todas as categorias"
                                                    >
                                                        Recolher
                                                    </Button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Quick Category Pills */}
                                        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
                                            <button
                                                type="button"
                                                onClick={() => setActiveCategoryFilter("TODAS")}
                                                className={cn(
                                                    "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider transition-all shrink-0 border",
                                                    activeCategoryFilter === "TODAS"
                                                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                                                        : "bg-white/5 text-slate-400 border-white/5 hover:bg-white/10 hover:text-slate-200"
                                                )}
                                            >
                                                Todas Categorias
                                            </button>
                                            {allAvailableCategories.map(cat => (
                                                <button
                                                    key={cat}
                                                    type="button"
                                                    onClick={() => setActiveCategoryFilter(activeCategoryFilter === cat ? "TODAS" : cat)}
                                                    className={cn(
                                                        "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider transition-all shrink-0 border",
                                                        activeCategoryFilter === cat
                                                            ? "bg-primary text-primary-foreground border-primary shadow-sm"
                                                            : "bg-white/5 text-slate-400 border-white/5 hover:bg-white/10 hover:text-slate-200"
                                                    )}
                                                >
                                                    {cat}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="space-y-6">
                                            {Object.entries(groupedBySupplier)
                                                .filter(([supplier]) => {
                                                    if (activeSupplierFilter === "TODOS") return true;
                                                    if (activeSupplierFilter === "CHM") return isCHM(supplier);
                                                    if (activeSupplierFilter === "BRUTA") return isBRUTA(supplier);
                                                    if (activeSupplierFilter === "OUTROS") return !isCHM(supplier) && !isBRUTA(supplier);
                                                    return true;
                                                })
                                                .map(([supplier, categories]) => {
                                                    const filteredCategories = Object.entries(categories).filter(([cat]) => 
                                                        activeCategoryFilter === "TODAS" || activeCategoryFilter === cat
                                                    );
                                                    if (filteredCategories.length === 0) return null;

                                                    const supplierSelectedCount = filteredCategories.flatMap(([_, items]) => items).filter(m => getEffectiveQuantity(m.id) > 0).length;
                                                    const supplierTotalCount = filteredCategories.flatMap(([_, items]) => items).length;

                                                    return (
                                                        <div key={supplier} className="space-y-3">
                                                            <div className={cn(
                                                                "flex items-center justify-between px-5 py-3 rounded-2xl border shadow-sm",
                                                                isCHM(supplier) ? "bg-emerald-500/5 border-emerald-500/20 shadow-[0_0_20px_rgba(16,185,129,0.05)]" :
                                                                isBRUTA(supplier) ? "bg-orange-500/5 border-orange-500/20 shadow-[0_0_20px_rgba(249,115,22,0.05)]" :
                                                                "bg-white/5 border-white/5"
                                                            )}>
                                                                <div className="flex items-center gap-3">
                                                                    <div className={cn(
                                                                        "w-2 h-7 rounded-full",
                                                                        isCHM(supplier) ? "bg-emerald-500" :
                                                                        isBRUTA(supplier) ? "bg-orange-500" :
                                                                        "bg-slate-400"
                                                                    )} />
                                                                    <div>
                                                                        <h4 className={cn(
                                                                            "font-black uppercase text-xs sm:text-sm tracking-widest flex items-center gap-2",
                                                                            isCHM(supplier) ? "text-emerald-500" :
                                                                            isBRUTA(supplier) ? "text-orange-500" :
                                                                            "text-slate-400"
                                                                        )}>
                                                                            {supplier}
                                                                        </h4>
                                                                    </div>
                                                                </div>
                                                                <div className="text-right">
                                                                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 bg-white/5 px-3 py-1 rounded-full border border-white/5">
                                                                        {supplierSelectedCount > 0 ? (
                                                                            <span className="text-emerald-400">{supplierSelectedCount} selecionados</span>
                                                                        ) : (
                                                                            `${supplierTotalCount} itens disponíveis`
                                                                        )}
                                                                    </span>
                                                                </div>
                                                            </div>

                                                            <Accordion 
                                                                type="multiple" 
                                                                value={openCategories}
                                                                onValueChange={setOpenCategories}
                                                                className="space-y-3"
                                                            >
                                                                {filteredCategories.map(([category, items]) => {
                                                                    const catSelectedCount = items.filter(m => getEffectiveQuantity(m.id) > 0).length;

                                                                    return (
                                                                        <AccordionItem key={`${supplier}-${category}`} value={category} className="border border-white/5 rounded-2xl px-4 sm:px-5 bg-white/5 shadow-sm overflow-hidden border-b-0">
                                                                            <AccordionTrigger className="hover:no-underline py-3 border-none">
                                                                                <div className="flex items-center gap-3">
                                                                                    <Badge className="bg-primary/10 text-primary border-none font-black text-[9px] uppercase tracking-widest px-2.5 py-0.5">
                                                                                        {items.length} ITENS
                                                                                    </Badge>
                                                                                    <span className="font-black uppercase text-xs tracking-tighter text-slate-300">{category}</span>
                                                                                    {catSelectedCount > 0 && (
                                                                                        <Badge className="bg-emerald-500/20 text-emerald-400 border-none font-black text-[8px] uppercase tracking-widest px-2 py-0.5">
                                                                                            {catSelectedCount} NO PROJETO
                                                                                        </Badge>
                                                                                    )}
                                                                                </div>
                                                                            </AccordionTrigger>
                                                                            <AccordionContent className="pb-4 border-none">
                                                                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-3 pt-2 pr-1.5">
                                                                                    {items.map(item => {
                                                                                        const qtyNum = getEffectiveQuantity(item.id);
                                                                                        const qtyStr = rawQuantities[item.id] !== undefined ? rawQuantities[item.id] : (qtyNum ? String(qtyNum) : "");
                                                                                        const currentPrice = customPrices[item.id] !== undefined ? customPrices[item.id] : item.unit_price;
                                                                                        const priceStr = rawPrices[item.id] !== undefined ? rawPrices[item.id] : String(currentPrice);
                                                                                        const isSelected = activeSelectedMaterialIds.includes(item.id) || qtyNum > 0;
                                                                                        return (
                                                                                            <div key={item.id} className={cn(
                                                                                                "relative flex items-center justify-between p-2.5 sm:p-3 pr-4 rounded-xl transition-all group border",
                                                                                                isSelected 
                                                                                                    ? "bg-primary/15 border-primary/40 shadow-sm ring-1 ring-primary/20" 
                                                                                                    : "bg-white/[0.02] border-white/5 hover:bg-white/5 hover:border-white/10"
                                                                                            )}>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(e) => handlePermanentDeleteCatalogItem(e, item)}
                                                                                                    title={`Excluir "${item.name}" permanentemente`}
                                                                                                    aria-label={`Excluir ${item.name} permanentemente`}
                                                                                                    className="absolute -top-1.5 -right-1.5 z-10 h-5 w-5 rounded-full bg-zinc-900/95 border border-white/15 text-slate-400 hover:bg-rose-600 hover:text-white hover:border-rose-400 hover:scale-110 active:scale-95 flex items-center justify-center transition-all shadow-md"
                                                                                                >
                                                                                                    <X className="h-2.5 w-2.5 stroke-[2.75]" />
                                                                                                </button>
                                                                                                <div className="flex flex-col min-w-0 flex-1 mr-2">
                                                                                                    <span className="text-[11px] font-bold text-slate-200 uppercase tracking-tight truncate" title={item.name}>{item.name}</span>
                                                                                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">{formatCurrency(currentPrice)} / {item.unit}</span>
                                                                                                </div>
                                                                                                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                                                                                                    {isSelected && (
                                                                                                        <div className="flex flex-col items-end">
                                                                                                            <span className="text-[7px] font-black text-slate-400 uppercase">R$/Unid.</span>
                                                                                                            <Input
                                                                                                                type="number"
                                                                                                                className="w-16 sm:w-[72px] h-8 rounded-lg text-right font-black text-[10px] border-white/10 focus:bg-white/10 text-white bg-white/5 px-1.5"
                                                                                                                value={priceStr}
                                                                                                                onChange={(e) => handlePriceChange(item.id, e.target.value)}
                                                                                                            />
                                                                                                        </div>
                                                                                                    )}
                                                                                                    <div className="flex flex-col items-end">
                                                                                                        {isSelected && (
                                                                                                            <span className="text-[7px] font-black text-slate-400 uppercase mr-1">Qtd</span>
                                                                                                        )}
                                                                                                        <div className="flex items-center gap-1">
                                                                                                            <Input
                                                                                                                type="number"
                                                                                                                placeholder="0"
                                                                                                                className={cn(
                                                                                                                    "h-8 rounded-lg text-center font-black text-xs transition-all",
                                                                                                                    isSelected 
                                                                                                                        ? "bg-primary text-primary-foreground border-primary font-extrabold shadow-md w-14" 
                                                                                                                        : "bg-white/5 border-white/10 text-white focus:bg-white/10 w-14 sm:w-16"
                                                                                                                )}
                                                                                                                value={qtyStr}
                                                                                                                onChange={(e) => handleQuantityChange(item.id, e.target.value)}
                                                                                                            />
                                                                                                        </div>
                                                                                                    </div>
                                                                                                </div>
                                                                                            </div>
                                                                                        );
                                                                                    })}
                                                                                </div>
                                                                            </AccordionContent>
                                                                        </AccordionItem>
                                                                    );
                                                                })}
                                                            </Accordion>
                                                        </div>
                                                    );
                                                })}
                                        </div>

                                        {Object.keys(calculateTotals.categoryTotals).length > 0 && (
                                            <div className="mt-12 p-8 border border-primary/20 bg-slate-100 dark:bg-white/5 rounded-[2.5rem] shadow-sm animate-in fade-in slide-in-from-bottom-4 duration-500">
                                                <div className="flex items-center gap-3 mb-6">
                                                    <div className="p-2 bg-primary/20 rounded-xl text-primary">
                                                        <Calculator size={18} />
                                                    </div>
                                                    <div>
                                                        <h4 className="font-black uppercase text-sm tracking-widest text-slate-900 dark:text-white">Planilha de Fechamento</h4>
                                                        <p className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest opacity-60">Resumo consolidado dos custos e precificação</p>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                                    <div className="space-y-4">
                                                        <span className="text-[10px] font-black uppercase text-primary tracking-widest flex items-center gap-2">
                                                            <div className="h-1 w-4 bg-primary rounded-full" /> Custos por Divisão
                                                        </span>
                                                        <div className="space-y-2">
                                                            {Object.entries(calculateTotals.categoryTotals).map(([cat, total]) => (
                                                                <div key={cat} className="flex justify-between items-center py-2 border-b border-slate-200 dark:border-white/5 last:border-0 group">
                                                                    <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 group-hover:text-primary transition-colors">{cat}</span>
                                                                    <span className="text-xs font-black text-slate-800 dark:text-slate-200">{formatCurrency(total)}</span>
                                                                </div>
                                                            ))}
                                                            <div className="flex justify-between items-center py-2 border-b border-slate-200 dark:border-white/5 last:border-0 group">
                                                                    <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 group-hover:text-primary transition-colors">Custo Operacional ({formData.days_estimated} dias)</span>
                                                                    <span className="text-xs font-black text-slate-800 dark:text-slate-200">{formatCurrency(calculateTotals.fixedCost)}</span>
                                                                </div>
                                                            <div className="pt-4 flex justify-between items-center text-primary">
                                                                <span className="text-[11px] font-black uppercase tracking-widest">Base de Custo Total</span>
                                                                <span className="text-base font-black tracking-tighter text-slate-900 dark:text-white">{formatCurrency(calculateTotals.totalCostPower)}</span>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="space-y-4 bg-slate-50 dark:bg-black/20 p-6 rounded-3xl border border-slate-200 dark:border-white/5 shadow-sm">
                                                        <span className="text-[10px] font-black uppercase text-primary tracking-widest flex items-center gap-2">
                                                            <div className="h-1 w-4 bg-primary rounded-full" /> Apuração de Preço
                                                        </span>
                                                        <div className="space-y-3">
                                                            <div className="flex justify-between items-center py-1 border-b border-slate-200/60 dark:border-white/5">
                                                                <span className="text-[10px] uppercase font-black text-slate-500 dark:text-slate-400">Lucro ({formData.profit_margin}%)</span>
                                                                <span className="text-xs font-black text-slate-800 dark:text-slate-200">{formatCurrency(calculateTotals.totalCostPower * (formData.profit_margin / 100))}</span>
                                                            </div>
                                                            <div className="flex justify-between items-center py-1 border-b border-slate-200/60 dark:border-white/5">
                                                                <span className="text-[10px] uppercase font-black text-slate-500 dark:text-slate-400">Comissão ({formData.commission}%)</span>
                                                                <span className="text-xs font-black text-amber-600 dark:text-amber-400">{formatCurrency(calculateTotals.totalCostPower * (formData.commission / 100))}</span>
                                                            </div>
                                                            <div className="flex justify-between items-center py-1 border-b border-slate-200/60 dark:border-white/5">
                                                                <span className="text-[10px] uppercase font-black text-slate-500 dark:text-slate-400">Imposto ({formData.tax}%)</span>
                                                                <span className="text-xs font-black text-slate-800 dark:text-slate-200">{formatCurrency(calculateTotals.totalCostPower * (formData.tax / 100))}</span>
                                                            </div>

                                                            <div className="flex justify-between items-end pt-2">
                                                                <div className="flex flex-col">
                                                                    <span className="text-[9px] font-black uppercase text-slate-500 dark:text-slate-400">01. Valor À Vista (PIX)</span>
                                                                    <span className="text-xs font-black text-slate-500 dark:text-slate-400 font-bold uppercase tracking-tight">Preço de Tabela</span>
                                                                </div>
                                                                <span className="text-sm font-black text-slate-900 dark:text-white underline decoration-primary/30 underline-offset-4">{formatCurrency(calculateTotals.baseValue)}</span>
                                                            </div>
                                                            <div className="pt-3 border-t border-amber-500/20 flex justify-between items-end">
                                                                <div className="flex flex-col">
                                                                    <span className="text-[9px] font-black uppercase text-amber-500">02. No Cartão de Crédito</span>
                                                                    <span className="text-sm font-black text-amber-500 uppercase tracking-tighter">Até 10x no Cartão</span>
                                                                    <span className="text-[10px] font-bold text-slate-400 mt-0.5">10x de {formatCurrency(calculateTotals.card10Value / 10)}</span>
                                                                </div>
                                                                <div className="text-right">
                                                                    <span className="text-lg font-black text-amber-500 tracking-tighter block">{formatCurrency(calculateTotals.card10Value)}</span>
                                                                    <span className="text-[8px] font-bold text-muted-foreground uppercase">(Cartão 10x)</span>
                                                                </div>
                                                            </div>
                                                            <div className="pt-3 border-t border-primary/20 flex justify-between items-end">
                                                                <div className="flex flex-col">
                                                                    <span className="text-[9px] font-black uppercase text-primary">03. No Cartão de Crédito</span>
                                                                    <span className="text-base font-black text-primary uppercase tracking-tighter">Até 21x no Cartão</span>
                                                                    <span className="text-[10px] font-bold text-slate-400 mt-0.5">21x de {formatCurrency(calculateTotals.card21Value / 21)}</span>
                                                                </div>
                                                                <div className="text-right">
                                                                    <span className="text-xl font-black text-primary tracking-tighter block">{formatCurrency(calculateTotals.card21Value)}</span>
                                                                    <span className="text-[8px] font-bold text-muted-foreground uppercase">(Cartão 21x - Não é crediário)</span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {deletedCatalogUndoQueue.length > 0 && (() => {
                                const latestUndo = deletedCatalogUndoQueue[0];
                                const remainingMs = Math.max(0, latestUndo.expiresAt - undoClockNow);
                                const remainingSec = Math.min(15, Math.max(1, Math.ceil(remainingMs / 1000)));
                                const progressPct = Math.min(100, Math.max(0, (remainingMs / CATALOG_UNDO_DURATION_MS) * 100));

                                return (
                                    <div className="shrink-0 bg-zinc-950/95 border-t border-amber-500/40 px-4 sm:px-6 py-2.5 relative overflow-hidden animate-in slide-in-from-bottom-2 duration-200">
                                        <div className="flex flex-wrap items-center justify-between gap-3 relative z-10">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className="h-7 w-7 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="text-xs font-black uppercase text-white truncate">
                                                            "{latestUndo.material.name}" excluído permanentemente
                                                        </span>
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-black bg-amber-500/20 text-amber-300 border border-amber-500/35">
                                                            ⏱ {remainingSec}s para voltar
                                                        </span>
                                                        {deletedCatalogUndoQueue.length > 1 && (
                                                            <span className="text-[10px] font-bold text-slate-400">
                                                                (+{deletedCatalogUndoQueue.length - 1} na fila)
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-[10px] text-slate-400">
                                                        Excluiu sem querer? Clique no botão ao lado para restaurar o item ao catálogo.
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0">
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    disabled={isRestoringCatalogItem}
                                                    onClick={() => handleUndoDeleteCatalogItem(latestUndo.uid)}
                                                    className="h-9 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-wider text-[11px] gap-1.5 shadow-lg shadow-amber-500/25"
                                                >
                                                    <RotateCcw className="h-3.5 w-3.5 stroke-[2.5]" />
                                                    Voltar Item ({remainingSec}s)
                                                </Button>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setDeletedCatalogUndoQueue((prev) =>
                                                            prev.filter((x) => x.uid !== latestUndo.uid)
                                                        )
                                                    }
                                                    className="h-8 w-8 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
                                                    title="Dispensar aviso"
                                                >
                                                    <X className="h-4 w-4" />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Barra regressiva visual dos 15+ segundos */}
                                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/5">
                                            <div
                                                className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-200 ease-linear"
                                                style={{ width: `${progressPct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="p-3 sm:p-6 shrink-0 bg-slate-100 dark:bg-zinc-950/80 border-t border-slate-200 dark:border-white/5 flex flex-col sm:flex-row gap-2.5 sm:gap-4 justify-between items-center">
                                <div className="flex items-center gap-2 sm:gap-3 text-slate-500 dark:text-slate-400 self-start sm:self-auto">
                                    <Package className="h-4 w-4 sm:h-5 sm:w-5" />
                                    <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest">
                                        {activeSelectedMaterialIds.filter(id => getEffectiveQuantity(id) > 0).length} itens selecionados
                                    </span>
                                </div>
                                <div className="flex gap-2 w-full sm:w-auto">
                                    <Button variant="ghost" onClick={handleDiscardDraft} disabled={isSavingBudget} className="flex-1 sm:flex-none h-11 sm:h-14 px-3 sm:px-8 font-black uppercase tracking-widest text-[10px] rounded-xl sm:rounded-2xl text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/5">Descartar</Button>
                                    <Button onClick={handleSaveBudget} disabled={isSavingBudget} className="flex-[2] sm:flex-none h-11 sm:h-14 px-4 sm:px-10 bg-primary font-black uppercase tracking-widest text-[10px] sm:text-xs rounded-xl sm:rounded-2xl shadow-2xl shadow-primary/20 group">
                                        {isSavingBudget ? "Salvando..." : "Finalizar e Salvar"}
                                        <ChevronRight className="h-4 w-4 ml-1 sm:ml-2 group-hover:translate-x-1 transition-transform" />
                                    </Button>
                                </div>
                            </div>
                        </DialogContent>
                    </Dialog>

            {activeTab === "orcamentos" ? (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                        <div className="glass-panel-pro rounded-3xl p-6 flex flex-col justify-between group relative overflow-hidden">
                            <div className="flex justify-between items-start">
                                <div className="p-2.5 bg-blue-500/10 rounded-2xl text-blue-400 group-hover:scale-110 transition-transform">
                                    <Calculator size={20} />
                                </div>
                                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 uppercase tracking-wider">
                                    {selectedYear} • Em Aberto
                                </span>
                            </div>
                            <div className="mt-4">
                                <div className="text-3xl font-black text-blue-400 metric-value tracking-tight">
                                    <AnimatedCounter 
                                        value={filteredBudgetsByYear.filter(b => b.status === "em_elaboracao").reduce((acc, curr) => acc + curr.total_value, 0)} 
                                        formatter={formatCurrency}
                                    />
                                </div>
                                <p className="text-[10px] text-muted-foreground font-semibold mt-1">Total em propostas pendentes</p>
                            </div>
                        </div>

                        <div className="glass-panel-pro rounded-3xl p-6 flex flex-col justify-between group relative overflow-hidden">
                            <div className="flex justify-between items-start">
                                <div className="p-2.5 bg-emerald-500/10 rounded-2xl text-emerald-400 group-hover:scale-110 transition-transform">
                                    <TrendingUp size={20} />
                                </div>
                                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 uppercase tracking-wider">
                                    {selectedYear} • Conversão
                                </span>
                            </div>
                            <div className="mt-4">
                                <div className="text-3xl font-black text-emerald-400 metric-value tracking-tight">
                                    <AnimatedCounter 
                                        value={filteredBudgetsByYear.length > 0 ? (filteredBudgetsByYear.filter(b => b.status === 'aprovado').length / filteredBudgetsByYear.length) * 100 : 0} 
                                        formatter={(v) => `${v.toFixed(0)}%`}
                                    />
                                </div>
                                <p className="text-[10px] text-muted-foreground font-semibold mt-1">Taxa de fechamento global</p>
                            </div>
                        </div>

                        <div className="glass-panel-pro rounded-3xl p-6 flex flex-col justify-between group relative overflow-hidden">
                            <div className="flex justify-between items-start">
                                <div className="p-2.5 bg-amber-500/10 rounded-2xl text-amber-400 group-hover:scale-110 transition-transform">
                                    <DollarSign size={20} />
                                </div>
                                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 uppercase tracking-wider">
                                    {selectedYear} • Médio
                                </span>
                            </div>
                            <div className="mt-4">
                                <div className="text-3xl font-black text-amber-400 metric-value tracking-tight">
                                    <AnimatedCounter 
                                        value={filteredBudgetsByYear.length > 0 ? (filteredBudgetsByYear.reduce((acc, curr) => acc + curr.total_value, 0) / filteredBudgetsByYear.length) : 0} 
                                        formatter={formatCurrency}
                                    />
                                </div>
                                <p className="text-[10px] text-muted-foreground font-semibold mt-1">Ticket médio por proposta</p>
                            </div>
                        </div>

                        <div className="glass-panel-pro rounded-3xl p-6 flex flex-col justify-between group relative overflow-hidden">
                            <div className="flex justify-between items-start">
                                <div className="p-2.5 bg-primary/10 rounded-2xl text-primary group-hover:scale-110 transition-transform">
                                    <Layers size={20} />
                                </div>
                                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary uppercase tracking-wider">
                                    Catálogo BJL
                                </span>
                            </div>
                            <div className="mt-4">
                                <div className="text-3xl font-black text-primary metric-value tracking-tight">
                                    <AnimatedCounter value={allMaterials.length} />
                                </div>
                                <p className="text-[10px] text-muted-foreground font-semibold mt-1">Materiais e insumos ativos</p>
                            </div>
                        </div>
                    </div>

                    <Card className="executive-card border-metallic shadow-2xl overflow-hidden rounded-[2.5rem]">
                        <CardHeader className="p-6 sm:p-8 border-b border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-6 bg-white/[0.02]">
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-primary/15 rounded-2xl text-primary border border-primary/25 shadow-sm">
                                    <HistoryIcon className="h-6 w-6" />
                                </div>
                                <div className="space-y-0.5">
                                    <CardTitle className="text-lg font-black uppercase tracking-tighter text-foreground">Histórico de Propostas</CardTitle>
                                    <p className="text-[9px] text-muted-foreground font-bold uppercase tracking-[0.2em] opacity-75">Acompanhamento de orçamentos emitidos</p>
                                </div>
                            </div>
                            <div className="flex flex-col lg:flex-row items-center gap-3 w-full lg:w-auto">
                                <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                                    <div className="bg-black/30 border border-white/10 p-1 rounded-2xl h-11 flex items-center shadow-sm">
                                        <button
                                            type="button"
                                            onClick={() => setFollowUpFilter('all')}
                                            className={cn(
                                                "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all",
                                                followUpFilter === 'all'
                                                    ? "bg-primary text-primary-foreground shadow-sm"
                                                    : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            Todos
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setFollowUpFilter('followup_due')}
                                            className={cn(
                                                "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1",
                                                followUpFilter === 'followup_due'
                                                    ? "bg-amber-500 text-black shadow-sm"
                                                    : "text-amber-400 hover:text-amber-300"
                                            )}
                                            title="Propostas em aberto há 3 ou mais dias sem fechamento"
                                        >
                                            <Clock size={11} />
                                            Follow-up (3d+)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setFollowUpFilter('pending')}
                                            className={cn(
                                                "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all",
                                                followUpFilter === 'pending'
                                                    ? "bg-white/15 text-white shadow-sm"
                                                    : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            Em Aberto
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setFollowUpFilter('aprovado')}
                                            className={cn(
                                                "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all",
                                                followUpFilter === 'aprovado'
                                                    ? "bg-emerald-600 text-white shadow-sm"
                                                    : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            Aprovados
                                        </button>
                                    </div>
                                </div>

                                <Tabs value={selectedYear} onValueChange={setSelectedYear} className="bg-black/30 border border-white/10 p-1 rounded-2xl h-11 shadow-sm">
                                    <TabsList className="bg-transparent h-full">
                                        {availableYears.map(year => (
                                            <TabsTrigger 
                                                key={year} 
                                                value={year} 
                                                className="px-4 h-full rounded-xl data-[state=active]:bg-primary data-[state=active]:text-primary-foreground font-black uppercase text-[10px] tracking-widest transition-all"
                                            >
                                                {year}
                                            </TabsTrigger>
                                        ))}
                                    </TabsList>
                                </Tabs>

                                {/* Seletor de Modo: Lista ou Pastas por Cliente */}
                                <div className="flex items-center gap-1 bg-black/30 border border-white/10 p-1 rounded-2xl h-11 shadow-sm">
                                    <button
                                        type="button"
                                        onClick={() => setListViewMode('list')}
                                        className={cn(
                                            "flex items-center gap-1.5 px-3 h-full rounded-xl font-black uppercase text-[10px] tracking-wider transition-all",
                                            listViewMode === 'list'
                                                ? "bg-primary text-primary-foreground shadow-sm"
                                                : "text-muted-foreground hover:text-foreground"
                                        )}
                                        title="Visualização em Lista Individual"
                                    >
                                        <List size={14} />
                                        <span>Lista</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setListViewMode('folders')}
                                        className={cn(
                                            "flex items-center gap-1.5 px-3 h-full rounded-xl font-black uppercase text-[10px] tracking-wider transition-all",
                                            listViewMode === 'folders'
                                                ? "bg-amber-500 text-black shadow-sm"
                                                : "text-muted-foreground hover:text-foreground"
                                        )}
                                        title="Visualizar Agrupado em Pastas de Obra por Cliente"
                                    >
                                        <Folder size={14} />
                                        <span>Pastas por Cliente</span>
                                    </button>
                                </div>

                                <div className="relative w-full sm:w-72">
                                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/60" />
                                    <Input
                                        placeholder="Pesquisar cliente..."
                                        className="pl-12 bg-white/[0.04] border-white/10 h-11 rounded-2xl text-xs font-medium shadow-inner focus:ring-2 focus:ring-primary/20 text-foreground"
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                    />
                                </div>
                            </div>
                        </CardHeader>
                         <CardContent className="p-0">
                            {listViewMode === 'folders' ? (
                                /* Visualização Agrupada em Pastas por Cliente */
                                <div className="p-6 space-y-4">
                                    {groupedBudgetsByClient.map(group => {
                                        const isExpanded = expandedFolders.includes(group.client_name);

                                        return (
                                            <div key={group.client_name} className="bg-zinc-950/60 rounded-2xl border border-white/10 shadow-sm overflow-hidden transition-all hover:border-amber-500/40">
                                                {/* Cabeçalho da Pasta */}
                                                <div 
                                                    className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/[0.02] hover:bg-white/[0.04] transition-colors cursor-pointer select-none"
                                                    onClick={() => toggleFolder(group.client_name)}
                                                >
                                                    <div className="flex items-center gap-4 flex-1">
                                                        <div className="h-12 w-12 rounded-2xl bg-amber-500/15 text-amber-400 flex items-center justify-center font-black text-lg border border-amber-500/30 shrink-0 shadow-inner">
                                                            {isExpanded ? <FolderOpen size={24} /> : <Folder size={24} />}
                                                        </div>
                                                        <div className="space-y-1">
                                                            <div className="flex flex-wrap items-center gap-2.5">
                                                                <h3 className="text-base font-black uppercase text-foreground leading-none">{group.client_name}</h3>
                                                                <span className="text-[10px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-400 px-2.5 py-0.5 rounded-full border border-amber-500/30">
                                                                    {group.budgets.length} {group.budgets.length === 1 ? 'Proposta' : 'Propostas'}
                                                                </span>
                                                                <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-400 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                                                                    {(group.materialsToBuy || []).length} Materiais p/ Comprar
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-tight">
                                                                {group.budgets.map(b => b.project_name).filter(Boolean).join(' • ')}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center justify-between md:justify-end gap-4 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-white/10" onClick={e => e.stopPropagation()}>
                                                        <div className="text-right">
                                                            <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60 block">Total da Obra</span>
                                                            <span className="text-base font-black text-foreground tabular-nums">{formatCurrency(group.totalValue)}</span>
                                                        </div>

                                                        <div className="flex items-center gap-2">
                                                            <Button
                                                                size="sm"
                                                                onClick={() => handleOpenUnifiedPrint(group.budgets)}
                                                                className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl px-3.5 h-9 shadow-sm flex items-center gap-1.5"
                                                                title="Gerar Proposta Comercial Única em PDF com todos os ambientes juntos"
                                                            >
                                                                <FileText size={14} />
                                                                <span>PDF Unificado</span>
                                                            </Button>

                                                            {group.budgets.length > 1 && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline"
                                                                    onClick={() => handleOpenMergeModalWithBudgets(group.budgets)}
                                                                    className="border-amber-500/40 text-amber-400 hover:bg-amber-500/10 font-black text-xs uppercase tracking-wider rounded-xl px-3 h-9 flex items-center gap-1.5"
                                                                    title="Juntar em 1 única pasta de projeto"
                                                                >
                                                                    <FolderPlus size={14} />
                                                                    <span>Juntar em Pasta</span>
                                                                </Button>
                                                            )}

                                                            <button
                                                                onClick={() => toggleFolder(group.client_name)}
                                                                className="p-2 text-muted-foreground hover:text-foreground rounded-xl hover:bg-white/10 transition-colors"
                                                                title={isExpanded ? "Recolher pasta" : "Abrir pasta"}
                                                            >
                                                                {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Conteúdo expandido da pasta do cliente */}
                                                {isExpanded && (
                                                    <div className="p-5 bg-black/40 border-t border-white/10 grid grid-cols-1 lg:grid-cols-2 gap-5">
                                                        {/* Coluna 1: Orçamentos */}
                                                        <div className="space-y-2.5 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
                                                            <div className="text-[10px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                                                                <FolderOpen size={13} />
                                                                Orçamentos deste Cliente:
                                                            </div>
                                                            <div className="divide-y divide-white/5">
                                                                {group.budgets.flatMap(orc => (orc.childBudgets && orc.childBudgets.length > 0 ? orc.childBudgets : [orc])).map((orc: any) => (
                                                                    <div key={orc.id} className="py-2.5 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.03] rounded-xl transition-colors">
                                                                        <div className="flex items-center gap-3">
                                                                            <span className="text-[10px] font-black text-amber-400/80 uppercase">
                                                                                #{getBudgetNumber(orc)}
                                                                            </span>
                                                                            <div>
                                                                                <span className="font-black text-xs uppercase text-foreground block">{orc.project_name}</span>
                                                                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                                                                    <span className="text-[10px] text-muted-foreground font-medium">
                                                                                        Orçado: {new Date(orc.created_at).toLocaleDateString('pt-BR')}
                                                                                    </span>
                                                                                    {getBudgetClosedDate(orc) && (
                                                                                        <span className="text-[9px] font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-0.5 rounded-md">
                                                                                            ✓ Fechado: {formatDate(getBudgetClosedDate(orc))}
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        </div>

                                                                        <div className="flex items-center justify-between sm:justify-end gap-3">
                                                                            <span className="font-black text-sm text-foreground tabular-nums">{formatCurrency(orc.total_value)}</span>
                                                                            <div className="flex items-center gap-1">
                                                                                <Button
                                                                                    variant="ghost"
                                                                                    size="icon"
                                                                                    className="h-8 w-8 rounded-lg text-slate-400 hover:text-primary"
                                                                                    onClick={() => handleEditBudget(orc)}
                                                                                    title="Editar materiais deste ambiente"
                                                                                >
                                                                                    <Pencil size={14} />
                                                                                </Button>
                                                                                <Button
                                                                                    variant="ghost"
                                                                                    size="icon"
                                                                                    className="h-8 w-8 rounded-lg text-slate-400 hover:text-emerald-400"
                                                                                    onClick={() => {
                                                                                        setPrintingBudget(orc);
                                                                                        setPrintingTab('commercial');
                                                                                    }}
                                                                                    title="Imprimir individual deste ambiente"
                                                                                >
                                                                                    <FileText size={14} />
                                                                                </Button>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>

                                                        {/* Coluna 2: Materiais para Comprar */}
                                                        <div className="space-y-2.5 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <div className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                                                                    <Package size={13} />
                                                                    Materiais que Tenho que Comprar ({(group.materialsToBuy || []).length})
                                                                </div>
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline"
                                                                    onClick={() => handleCopyFolderMaterials({
                                                                        client_name: group.client_name,
                                                                        project_name: group.budgets.map(b => b.project_name).join(" + "),
                                                                        materialsToBuy: group.materialsToBuy
                                                                    })}
                                                                    className="h-7 px-2.5 text-[10px] font-black uppercase border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 rounded-lg flex items-center gap-1"
                                                                >
                                                                    <Copy size={11} />
                                                                    Copiar Lista
                                                                </Button>
                                                            </div>
                                                            <div className="max-h-60 overflow-y-auto divide-y divide-white/5 pr-1">
                                                                {(group.materialsToBuy || []).map((mat: any, idx: number) => (
                                                                    <div key={idx} className="py-2 px-2 flex items-center justify-between gap-2 text-xs">
                                                                        <div className="min-w-0">
                                                                            <p className="font-bold text-foreground truncate uppercase text-[11px]">{mat.name}</p>
                                                                            <span className="text-[9px] text-muted-foreground uppercase">{mat.category} • {mat.supplier}</span>
                                                                        </div>
                                                                        <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-black text-[11px] shrink-0">
                                                                            {mat.quantity} {mat.unit}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                                {(!group.materialsToBuy || group.materialsToBuy.length === 0) && (
                                                                    <p className="text-xs text-muted-foreground py-4 text-center italic">Nenhum material listado.</p>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {groupedBudgetsByClient.length === 0 && (
                                        <div className="py-20 text-center text-muted-foreground italic uppercase text-[10px] font-black tracking-widest opacity-40">
                                            Nenhum orçamento encontrado
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <>
                                    {/* Table view for md and up */}
                                    <div className="overflow-x-auto webkit-overflow-scrolling-touch">
                                <table className="w-full text-xs min-w-[650px]">
                                    <thead>
                                        <tr className="bg-white/[0.03] text-muted-foreground h-16 border-b border-white/[0.06]">
                                            <th className="pl-6 pr-2 text-left w-10">
                                                <input 
                                                    type="checkbox"
                                                    checked={filteredBudgets.length > 0 && selectedBudgetIds.length === filteredBudgets.length}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedBudgetIds(filteredBudgets.map(b => b.id));
                                                        } else {
                                                            setSelectedBudgetIds([]);
                                                        }
                                                    }}
                                                    className="rounded border-white/20 bg-white/5 accent-primary text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                                                    title="Selecionar todos"
                                                />
                                            </th>
                                            <th className="px-6 text-left font-black uppercase tracking-[0.1em] text-[10px]">Identificação</th>
                                            <th className="px-6 text-left font-black uppercase tracking-[0.1em] text-[10px]">Projeto / Pasta</th>
                                            <th className="px-6 text-left font-black uppercase tracking-[0.1em] text-[10px]">Data</th>
                                            <th className="px-6 text-right font-black uppercase tracking-[0.1em] text-[10px]">Status</th>
                                            <th className="px-6 text-right font-black uppercase tracking-[0.1em] text-[10px]">Valor Total</th>
                                            <th className="px-6 text-right font-black uppercase tracking-[0.1em] text-[10px]">Ações</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/[0.05]">
                                        {filteredBudgets.map((orc) => {
                                            const isFolderOpen = expandedBudgetFolders.includes(orc.id);
                                            const hasChildBudgets = orc.childBudgets && orc.childBudgets.length > 0;
                                            const canExpandFolder = orc.isFolder || (orc.materialsToBuy && orc.materialsToBuy.length > 0);

                                            return (
                                                <React.Fragment key={orc.id}>
                                                    <tr
                                                        className={cn(
                                                            "hover:bg-white/[0.04] transition-all group",
                                                            selectedBudgetIds.includes(orc.id) && "bg-amber-500/10",
                                                            orc.isFolder && "bg-amber-500/[0.03]",
                                                            isFolderOpen && "bg-amber-500/[0.08]"
                                                        )}
                                                    >
                                                        <td className="pl-6 pr-2 py-6">
                                                            <input 
                                                                type="checkbox"
                                                                checked={selectedBudgetIds.includes(orc.id)}
                                                                onChange={(e) => {
                                                                    e.stopPropagation();
                                                                    if (e.target.checked) {
                                                                        setSelectedBudgetIds(prev => [...prev, orc.id]);
                                                                    } else {
                                                                        setSelectedBudgetIds(prev => prev.filter(id => id !== orc.id));
                                                                    }
                                                                }}
                                                                className="rounded border-white/20 bg-white/5 accent-primary text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                                                            />
                                                        </td>
                                                        <td
                                                            className={cn("px-6 py-6", canExpandFolder && "cursor-pointer")}
                                                            onClick={() => canExpandFolder && toggleBudgetFolder(orc.id)}
                                                        >
                                                            <div className="flex items-center gap-3">
                                                                {orc.isFolder ? (
                                                                    <div className="h-11 w-11 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center font-black text-amber-400 shadow-sm group-hover:scale-105 transition-transform">
                                                                        {isFolderOpen ? <FolderOpen size={20} /> : <Folder size={20} />}
                                                                    </div>
                                                                ) : (
                                                                    <div className="h-10 w-10 rounded-xl bg-muted/30 flex items-center justify-center font-black text-xs text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary transition-colors">
                                                                        {orc.client_name.charAt(0)}
                                                                    </div>
                                                                )}
                                                                <div className="flex flex-col">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="font-black text-[13px] uppercase text-foreground group-hover:text-primary transition-colors leading-tight">
                                                                            {orc.client_name}
                                                                        </span>
                                                                        {orc.isFolder && (
                                                                            <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30">
                                                                                Pasta
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <span className="text-[9px] font-black text-muted-foreground uppercase tracking-widest opacity-40">
                                                                        Ref: #{getBudgetNumber(orc)}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td
                                                            className={cn("px-8 py-6", canExpandFolder && "cursor-pointer")}
                                                            onClick={() => canExpandFolder && toggleBudgetFolder(orc.id)}
                                                        >
                                                            <div className="flex flex-col items-start gap-1.5">
                                                                <span className="font-bold text-[11px] uppercase text-muted-foreground tracking-tighter bg-muted/20 px-3 py-1.5 rounded-lg border border-border/5">
                                                                    {orc.project_name}
                                                                </span>
                                                                {orc.isFolder ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            toggleBudgetFolder(orc.id);
                                                                        }}
                                                                        className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border border-amber-500/30 transition-all"
                                                                    >
                                                                        {isFolderOpen ? <FolderOpen size={12} /> : <Folder size={12} />}
                                                                        <span>
                                                                            {hasChildBudgets
                                                                                ? `${orc.childBudgets.length} Orçamentos + ${(orc.materialsToBuy || []).length} Materiais`
                                                                                : `Abrir Pasta (${(orc.materialsToBuy || []).length} Materiais p/ Comprar)`}
                                                                        </span>
                                                                        {isFolderOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                                                    </button>
                                                                ) : (
                                                                    (orc.materialsToBuy || []).length > 0 && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                toggleBudgetFolder(orc.id);
                                                                            }}
                                                                            className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-muted-foreground/70 hover:text-amber-400 transition-colors"
                                                                        >
                                                                            <Package size={11} />
                                                                            <span>Ver {orc.materialsToBuy.length} materiais de compra</span>
                                                                            {isFolderOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                                                                        </button>
                                                                    )
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-8 py-6">
                                                            {(() => {
                                                                const closedDt = getBudgetClosedDate(orc);
                                                                const compLabel = getCompetenceLabel(closedDt);
                                                                if (closedDt) {
                                                                    return (
                                                                        <div className="flex flex-col gap-1">
                                                                            <span className="inline-flex items-center gap-1 text-[11px] font-black text-emerald-400 whitespace-nowrap">
                                                                                ✓ Fechado: {formatDate(closedDt)}
                                                                            </span>
                                                                            {compLabel && (
                                                                                <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 w-fit">
                                                                                    Comissão: {compLabel}
                                                                                </span>
                                                                            )}
                                                                            <span className="text-[10px] text-muted-foreground/60 font-semibold whitespace-nowrap">
                                                                                Orçado: {new Date(orc.created_at).toLocaleDateString('pt-BR')}
                                                                            </span>
                                                                        </div>
                                                                    );
                                                                }
                                                                return (
                                                                    <div className="flex items-center gap-2 text-muted-foreground/70 font-bold text-[11px]">
                                                                        {new Date(orc.created_at).toLocaleDateString('pt-BR')}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>
                                                        <td className="px-8 py-6 text-right">
                                                            {getStatusBadge(orc.status, orc)}
                                                        </td>
                                                        <td className="px-8 py-6 text-right">
                                                            <div className="flex flex-col items-end">
                                                                <span className="font-black text-sm text-foreground tabular-nums group-hover:text-primary transition-colors">{formatCurrency(orc.total_value)}</span>
                                                                {orc.isPartiallyApproved ? (
                                                                    <span className="text-[10px] font-black text-emerald-400 uppercase">
                                                                        ✓ Fechado: {formatCurrency(orc.approvedChildrenValue)}
                                                                    </span>
                                                                ) : hasChildBudgets && Math.abs(orc.childrenSumValue - orc.total_value) >= 1 ? (
                                                                    <span className="text-[9px] font-black text-amber-400/80 uppercase">
                                                                        Soma Ambientes: {formatCurrency(orc.childrenSumValue)}
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-[9px] font-black text-muted-foreground/50 uppercase">
                                                                        Base: {formatCurrency(orc.total_cost * orc.markup_factor)}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-8 py-6 text-right">
                                                             <div className="flex justify-end gap-2 pr-2">
                                                                 {/* Botão Abrir Pasta Rápido */}
                                                                 {orc.isFolder && (
                                                                     <Button
                                                                         variant="ghost"
                                                                         size="icon"
                                                                         className={cn(
                                                                             "h-10 w-10 rounded-xl transition-all active:scale-95 border",
                                                                             isFolderOpen
                                                                                 ? "bg-amber-500 text-slate-950 border-amber-500"
                                                                                 : "hover:bg-amber-500/15 text-amber-400 border-amber-500/30"
                                                                         )}
                                                                         onClick={() => toggleBudgetFolder(orc.id)}
                                                                         title={isFolderOpen ? "Fechar Pasta" : "Abrir Pasta (Ver os orçamentos separados e materiais para comprar)"}
                                                                     >
                                                                         {isFolderOpen ? <FolderOpen size={16} /> : <Folder size={16} />}
                                                                     </Button>
                                                                 )}
                                                                 {/* WhatsApp Follow-up Rápido */}
                                                                 <Button
                                                                     variant="ghost"
                                                                     size="icon"
                                                                     className="h-10 w-10 rounded-xl hover:bg-emerald-500/10 text-emerald-600 hover:text-emerald-700 transition-all active:scale-95 border border-emerald-500/20"
                                                                     onClick={() => handleOpenWhatsAppFollowUp(orc)}
                                                                     title="Enviar Follow-up no WhatsApp"
                                                                 >
                                                                     <MessageSquare size={16} />
                                                                 </Button>
                                                                 {orc.status !== 'aprovado' ? (
                                                                     <Button 
                                                                         variant="ghost" 
                                                                         size="icon" 
                                                                         className="h-10 w-10 rounded-xl hover:bg-emerald-500/10 text-emerald-500 hover:text-emerald-600 transition-all active:scale-95 border border-emerald-500/10"
                                                                         onClick={() => {
                                                                             if (orc.isFolder && orc.childBudgets?.length > 1) {
                                                                                 const envNames = orc.childBudgets.map((c: any) => c.project_name).join(' + ');
                                                                                 if (confirm(`Esta pasta possui ${orc.childBudgets.length} ambientes (${envNames}).\n\nClique em OK para FECHAR TODOS OS AMBIENTES juntos.\n\nOu clique em CANCELAR se o cliente fechou APENAS 1 AMBIENTE (a pasta será aberta para você clicar em "✓ Fechar" só no ambiente escolhido).`)) {
                                                                                     handleApproveBudgetWithWorkflow(orc);
                                                                                 } else {
                                                                                     if (!isFolderOpen) toggleBudgetFolder(orc.id);
                                                                                     toast.info('Pasta aberta! Clique no botão verde "✓ Fechar" ao lado do ambiente que o cliente fechou.');
                                                                                 }
                                                                             } else if (confirm(`Aprovar projeto e oficializar cliente para "${orc.client_name}"?`)) {
                                                                                 handleApproveBudgetWithWorkflow(orc);
                                                                             }
                                                                         }}
                                                                         title={orc.isFolder && orc.childBudgets?.length > 1 ? "Fechar Todos ou Escolher Ambiente na Pasta" : "Aprovar e Pedir Materiais"}
                                                                     >
                                                                         <CheckCircle2 size={18} />
                                                                     </Button>
                                                                 ) : (
                                                                     <Button 
                                                                         variant="ghost" 
                                                                         size="icon" 
                                                                         className="h-10 w-10 rounded-xl hover:bg-rose-500/10 text-rose-500 hover:text-rose-600 transition-all active:scale-95 border border-rose-500/10 animate-pulse"
                                                                         onClick={() => {
                                                                             if (confirm(`Remover aprovação de "${orc.client_name}"? Isso também excluirá os materiais da lista de pedidos.`)) {
                                                                                 cancelBudgetApproval(orc);
                                                                                 if (orc.childBudgets?.length > 0) {
                                                                                     orc.childBudgets.forEach((c: any) => {
                                                                                         supabase.from('budgets').update({ status: 'em_elaboracao' }).eq('id', c.id);
                                                                                     });
                                                                                     refreshBudgets();
                                                                                 }
                                                                             }
                                                                         }}
                                                                         title="Remover Aprovação (Voltar para Edição)"
                                                                     >
                                                                         <RotateCcw size={18} />
                                                                     </Button>
                                                                 )}
                                                                 <Button 
                                                                     variant="ghost" 
                                                                     size="icon" 
                                                                     className="h-10 w-10 rounded-xl hover:bg-primary/10 text-slate-400 hover:text-primary transition-all active:scale-95 border border-white/10"
                                                                     onClick={() => handleEditBudget(orc)}
                                                                     title="Editar Orçamento"
                                                                 >
                                                                     <Pencil size={16} />
                                                                 </Button>
                                                                 <Button 
                                                                     variant="ghost" 
                                                                     size="icon" 
                                                                     className="h-10 w-10 rounded-xl hover:bg-amber-500/10 text-amber-500 hover:text-amber-400 transition-all active:scale-95 border border-amber-500/20"
                                                                     onClick={() => setStockSyncBudget(orc)}
                                                                     title="Conciliar Estoque & Lista de Compras"
                                                                 >
                                                                     <Package size={16} />
                                                                 </Button>
                                                                 <Button 
                                                                     variant="ghost" 
                                                                     size="icon" 
                                                                     className="h-10 w-10 rounded-xl hover:bg-emerald-500/10 text-slate-400 hover:text-emerald-400 transition-all active:scale-95 border border-white/10"
                                                                     onClick={() => {
                                                                         setPrintingBudget({
                                                                             ...orc,
                                                                             budget_items: (orc.consolidatedBudgetItems && orc.consolidatedBudgetItems.length > 0)
                                                                                 ? orc.consolidatedBudgetItems
                                                                                 : orc.budget_items
                                                                         });
                                                                         setPrintingTab('commercial');
                                                                     }}
                                                                     title="Imprimir Proposta / PDF"
                                                                 >
                                                                     <FileText size={16} />
                                                                 </Button>
                                                                <Button 
                                                                    variant="ghost" 
                                                                    size="icon" 
                                                                    className="h-10 w-10 text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 hover:border-rose-500/30 transition-colors border border-white/10 rounded-xl ml-1"
                                                                    onClick={() => handleDeleteFolderOrBudget(orc)}
                                                                    title="Excluir Orçamento / Pasta"
                                                                >
                                                                    <Trash2 size={16} />
                                                                </Button>
                                                            </div>
                                                        </td>
                                                    </tr>

                                                    {/* INTERIOR DA PASTA (EXPANSÍVEL): OS DOIS ORÇAMENTOS SEPARADOS + MATERIAIS PARA COMPRAR */}
                                                    {isFolderOpen && (
                                                        <tr className="bg-zinc-950/90 border-b border-amber-500/30">
                                                            <td colSpan={7} className="px-6 py-6">
                                                                <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-b from-amber-500/[0.06] to-black/60 p-5 sm:p-6 space-y-5 shadow-2xl">
                                                                    {/* Topo da Pasta Aberta */}
                                                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
                                                                        <div className="flex items-center gap-3">
                                                                            <div className="h-10 w-10 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center font-black shadow-md">
                                                                                <FolderOpen size={20} />
                                                                            </div>
                                                                            <div>
                                                                                <h4 className="text-sm font-black uppercase text-white tracking-wide">
                                                                                    Pasta do Cliente: {orc.client_name}
                                                                                </h4>
                                                                                <p className="text-[11px] font-bold text-amber-400/90 uppercase">
                                                                                    {orc.project_name}
                                                                                </p>
                                                                            </div>
                                                                        </div>

                                                                        <div className="flex flex-wrap items-center gap-2">
                                                                            <Button
                                                                                size="sm"
                                                                                onClick={() => {
                                                                                    setPrintingBudget({
                                                                                        ...orc,
                                                                                        budget_items: (orc.consolidatedBudgetItems && orc.consolidatedBudgetItems.length > 0)
                                                                                            ? orc.consolidatedBudgetItems
                                                                                            : orc.budget_items
                                                                                    });
                                                                                    setPrintingTab('commercial');
                                                                                }}
                                                                                className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[10px] uppercase tracking-wider rounded-xl h-9 px-3.5 flex items-center gap-1.5"
                                                                            >
                                                                                <FileText size={13} />
                                                                                Proposta Juntos p/ Cliente (PDF)
                                                                            </Button>
                                                                            <Button
                                                                                size="sm"
                                                                                variant="outline"
                                                                                onClick={() => setStockSyncBudget(orc)}
                                                                                className="border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 font-black text-[10px] uppercase tracking-wider rounded-xl h-9 px-3.5 flex items-center gap-1.5"
                                                                            >
                                                                                <Package size={13} />
                                                                                Conciliar com Estoque
                                                                            </Button>
                                                                            <Button
                                                                                size="sm"
                                                                                variant="outline"
                                                                                onClick={() => handleCopyFolderMaterials(orc)}
                                                                                className="border-white/15 text-slate-200 hover:bg-white/10 font-black text-[10px] uppercase tracking-wider rounded-xl h-9 px-3.5 flex items-center gap-1.5"
                                                                            >
                                                                                <Copy size={13} />
                                                                                Copiar Lista de Compras
                                                                            </Button>
                                                                        </div>
                                                                    </div>

                                                                    <div className={cn("grid gap-6", hasChildBudgets ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1")}>
                                                                        {/* BLOCO 1: OS ORÇAMENTOS SEPARADOS QUE FORAM JUNTADOS */}
                                                                        {hasChildBudgets && (
                                                                            <div className="lg:col-span-5 bg-black/50 border border-white/10 rounded-2xl p-4 flex flex-col justify-between space-y-4">
                                                                                <div className="space-y-3">
                                                                                    <div className="flex items-center justify-between">
                                                                                        <span className="text-[11px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-2">
                                                                                            <Layers size={14} />
                                                                                            Orçamentos Separados ({orc.childBudgets.length})
                                                                                        </span>
                                                                                        <span className="text-[10px] font-bold text-slate-400 uppercase">
                                                                                            Ambientes Orçados
                                                                                        </span>
                                                                                    </div>

                                                                                    <div className="space-y-2">
                                                                                        {orc.childBudgets.map((child: any) => {
                                                                                            const isChildApproved = child.status === 'aprovado';
                                                                                            return (
                                                                                                <div
                                                                                                    key={child.id}
                                                                                                    className={cn(
                                                                                                        "p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors",
                                                                                                        isChildApproved
                                                                                                            ? "bg-emerald-500/10 border-emerald-500/40"
                                                                                                            : "bg-white/[0.04] hover:bg-white/[0.07] border-white/10"
                                                                                                    )}
                                                                                                >
                                                                                                    <div className="min-w-0">
                                                                                                        <div className="flex flex-wrap items-center gap-2">
                                                                                                            <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 uppercase">
                                                                                                                #{getBudgetNumber(child)}
                                                                                                            </span>
                                                                                                            <span className="font-black text-xs uppercase text-white truncate">
                                                                                                                {child.project_name}
                                                                                                            </span>
                                                                                                            {isChildApproved && (
                                                                                                                <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950 uppercase tracking-wider">
                                                                                                                    ✓ Fechado
                                                                                                                </span>
                                                                                                            )}
                                                                                                        </div>
                                                                                                        <span className="text-[10px] text-slate-400 font-semibold block mt-1">
                                                                                                            {(child.budget_items || []).filter((i: any) => i.budget_materials?.category !== 'SERVICOS').length} itens de material • {child.days_estimated || 1} dia(s) prod.
                                                                                                            {getBudgetClosedDate(child) && (
                                                                                                                <span className="text-emerald-400 font-bold"> • Fechado em {formatDate(getBudgetClosedDate(child))}</span>
                                                                                                            )}
                                                                                                        </span>
                                                                                                    </div>

                                                                                                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                                                                                        <span className={cn("font-black text-sm tabular-nums mr-1", isChildApproved ? "text-emerald-400" : "text-amber-400")}>
                                                                                                            {formatCurrency(child.total_value)}
                                                                                                        </span>

                                                                                                        {/* Botão para Fechar APENAS este ambiente (ex: Quarto da Filha) */}
                                                                                                        {!isChildApproved ? (
                                                                                                            <Button
                                                                                                                size="sm"
                                                                                                                className="h-8 px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-[10px] uppercase tracking-wider flex items-center gap-1"
                                                                                                                onClick={() => {
                                                                                                                    if (confirm(`Fechar apenas o ambiente "${child.project_name}" de ${orc.client_name} (${formatCurrency(child.total_value)})?\n\nA lista de materiais para compra mostrará automaticamente apenas os itens deste ambiente fechado.`)) {
                                                                                                                        handleApproveSingleChildInFolder(child, orc);
                                                                                                                    }
                                                                                                                }}
                                                                                                                title="Fechar apenas este ambiente"
                                                                                                            >
                                                                                                                <CheckCircle2 size={13} />
                                                                                                                <span>Fechar</span>
                                                                                                            </Button>
                                                                                                        ) : (
                                                                                                            <Button
                                                                                                                variant="ghost"
                                                                                                                size="icon"
                                                                                                                className="h-8 w-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30"
                                                                                                                onClick={() => {
                                                                                                                    if (confirm(`Desfazer o fechamento do ambiente "${child.project_name}"?`)) {
                                                                                                                        handleCancelSingleChildInFolder(child, orc);
                                                                                                                    }
                                                                                                                }}
                                                                                                                title="Desfazer fechamento deste ambiente"
                                                                                                            >
                                                                                                                <RotateCcw size={13} />
                                                                                                            </Button>
                                                                                                        )}

                                                                                                        <Button
                                                                                                            variant="ghost"
                                                                                                            size="icon"
                                                                                                            className="h-8 w-8 rounded-lg bg-white/5 hover:bg-primary/20 text-slate-300 hover:text-primary"
                                                                                                            onClick={() => handleEditBudget(child)}
                                                                                                            title="Editar este orçamento separado"
                                                                                                        >
                                                                                                            <Pencil size={13} />
                                                                                                        </Button>
                                                                                                        <Button
                                                                                                            variant="ghost"
                                                                                                            size="icon"
                                                                                                            className="h-8 w-8 rounded-lg bg-white/5 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-400"
                                                                                                            onClick={() => {
                                                                                                                setPrintingBudget(child);
                                                                                                                setPrintingTab('commercial');
                                                                                                            }}
                                                                                                            title="Ver PDF apenas deste ambiente"
                                                                                                        >
                                                                                                            <FileText size={13} />
                                                                                                        </Button>
                                                                                                    </div>
                                                                                                </div>
                                                                                            );
                                                                                        })}
                                                                                    </div>
                                                                                </div>

                                                                                {/* Resumo comparativo dos orçamentos separados vs juntos */}
                                                                                <div className="pt-3 border-t border-white/10 space-y-1.5 text-xs">
                                                                                    <div className="flex justify-between items-center text-slate-400 font-bold">
                                                                                        <span>Soma dos Orçamentos Separados:</span>
                                                                                        <span className="tabular-nums">{formatCurrency(orc.childrenSumValue)}</span>
                                                                                    </div>
                                                                                    <div className="flex justify-between items-center text-white font-black">
                                                                                        <span>Valor Juntos (Proposta Cliente):</span>
                                                                                        <span className="text-amber-400 text-sm tabular-nums">{formatCurrency(orc.total_value)}</span>
                                                                                    </div>
                                                                                    {orc.approvedChildBudgets && orc.approvedChildBudgets.length > 0 && (
                                                                                        <div className="flex justify-between items-center text-emerald-400 font-black pt-1 border-t border-emerald-500/20">
                                                                                            <span>✓ Fechado ({orc.approvedChildBudgets.map((c: any) => c.project_name).join(' + ')}):</span>
                                                                                            <span className="text-sm tabular-nums">{formatCurrency(orc.approvedChildrenValue)}</span>
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        {/* BLOCO 2: MATERIAIS QUE TENHO QUE COMPRAR */}
                                                                        <div className={cn("bg-black/50 border border-white/10 rounded-2xl p-4 space-y-3", hasChildBudgets ? "lg:col-span-7" : "col-span-1")}>
                                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                                <div className="flex flex-wrap items-center gap-2">
                                                                                    <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                                                                                        <Package size={14} />
                                                                                        Materiais que Tenho que Comprar ({(orc.materialsToBuy || []).length})
                                                                                    </span>
                                                                                    {orc.isPartiallyApproved && (
                                                                                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                                                                            Apenas fechado: {orc.approvedChildBudgets.map((c: any) => c.project_name).join(' + ')}
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                                <div className="flex items-center gap-3">
                                                                                    <span className="text-[10px] font-black uppercase text-slate-400">
                                                                                        Custo Materiais: <strong className="text-white">{formatCurrency(orc.totalMaterialsCost || 0)}</strong>
                                                                                    </span>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => {
                                                                                            setPrintingBudget({
                                                                                                ...orc,
                                                                                                budget_items: (orc.consolidatedBudgetItems && orc.consolidatedBudgetItems.length > 0)
                                                                                                    ? orc.consolidatedBudgetItems
                                                                                                    : orc.budget_items
                                                                                            });
                                                                                            setPrintingTab('technical');
                                                                                        }}
                                                                                        className="text-[10px] font-black uppercase text-amber-400 hover:underline flex items-center gap-1"
                                                                                    >
                                                                                        <Printer size={11} />
                                                                                        Imprimir Lista
                                                                                    </button>
                                                                                </div>
                                                                            </div>

                                                                            <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/5 bg-zinc-950/60">
                                                                                {(orc.materialsToBuy || []).map((mat: any, mIdx: number) => (
                                                                                    <div key={mIdx} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white/[0.03] transition-colors">
                                                                                        <div className="min-w-0 space-y-1">
                                                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                                                <span className="font-black text-xs uppercase text-white">
                                                                                                    {mat.name}
                                                                                                </span>
                                                                                                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-white/10 text-slate-300">
                                                                                                    {mat.category}
                                                                                                </span>
                                                                                                {mat.supplier && (
                                                                                                    <span className={cn(
                                                                                                        "text-[9px] font-black uppercase px-2 py-0.5 rounded",
                                                                                                        mat.supplier === "CHM Morais"
                                                                                                            ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                                                                                                            : mat.supplier === "BRUTA"
                                                                                                            ? "bg-orange-500/15 text-orange-400 border border-orange-500/30"
                                                                                                            : "bg-white/5 text-slate-400"
                                                                                                    )}>
                                                                                                        {mat.supplier}
                                                                                                    </span>
                                                                                                )}
                                                                                            </div>
                                                                                            {mat.breakdown && mat.breakdown.length > 1 && (
                                                                                                <p className="text-[10px] font-bold text-amber-400/90 uppercase">
                                                                                                    Soma: {mat.breakdown.map((b: any) => `${b.envName}: ${b.qty}`).join(" + ")}
                                                                                                </p>
                                                                                            )}
                                                                                        </div>

                                                                                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                                                                            <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                                                                                                {formatCurrency(mat.total_price)}
                                                                                            </span>
                                                                                            <span className="px-3 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-black text-xs tabular-nums">
                                                                                                Comprar: {mat.quantity} {mat.unit}
                                                                                            </span>
                                                                                        </div>
                                                                                    </div>
                                                                                ))}

                                                                                {(!orc.materialsToBuy || orc.materialsToBuy.length === 0) && (
                                                                                    <div className="py-8 text-center text-slate-400 text-xs italic">
                                                                                        Nenhum material físico cadastrado neste orçamento.
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {/* Card view for mobile */}
                            <div className="md:hidden divide-y divide-border/5">
                                {filteredBudgets.map((orc) => {
                                    const isFolderOpen = expandedBudgetFolders.includes(orc.id);
                                    const hasChildBudgets = orc.childBudgets && orc.childBudgets.length > 0;

                                    return (
                                        <div key={orc.id} className={cn("p-6 space-y-4", selectedBudgetIds.includes(orc.id) && "bg-amber-500/10")}>
                                            <div className="flex justify-between items-start">
                                                <div className="flex items-center gap-3">
                                                    <input 
                                                        type="checkbox"
                                                        checked={selectedBudgetIds.includes(orc.id)}
                                                        onChange={(e) => {
                                                            if (e.target.checked) {
                                                                setSelectedBudgetIds(prev => [...prev, orc.id]);
                                                            } else {
                                                                setSelectedBudgetIds(prev => prev.filter(id => id !== orc.id));
                                                            }
                                                        }}
                                                        className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                                                    />
                                                    {orc.isFolder ? (
                                                        <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center font-black text-amber-400">
                                                            {isFolderOpen ? <FolderOpen size={18} /> : <Folder size={18} />}
                                                        </div>
                                                    ) : (
                                                        <div className="h-10 w-10 rounded-xl bg-muted/30 flex items-center justify-center font-black text-xs text-muted-foreground">
                                                            {orc.client_name.charAt(0)}
                                                        </div>
                                                    )}
                                                    <div className="flex flex-col">
                                                        <span className="font-black text-[13px] uppercase text-foreground leading-tight">{orc.client_name}</span>
                                                        <span className="text-[9px] font-black text-muted-foreground uppercase tracking-widest opacity-40">Ref: #{getBudgetNumber(orc)} • Orçado {new Date(orc.created_at).toLocaleDateString('pt-BR')}</span>
                                                        {getBudgetClosedDate(orc) && (
                                                            <span className="text-[9px] font-black text-emerald-400 uppercase tracking-wider mt-0.5">
                                                                ✓ Fechado: {formatDate(getBudgetClosedDate(orc))} ({getCompetenceLabel(getBudgetClosedDate(orc))})
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                {getStatusBadge(orc.status, orc)}
                                            </div>
                                            
                                            <div className="flex flex-col gap-2">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Projeto</span>
                                                <span className="font-bold text-[11px] uppercase text-muted-foreground tracking-tighter bg-muted/20 px-3 py-1.5 rounded-lg border border-border/5 w-fit">{orc.project_name}</span>
                                                {(orc.isFolder || (orc.materialsToBuy || []).length > 0) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleBudgetFolder(orc.id)}
                                                        className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 w-fit"
                                                    >
                                                        {isFolderOpen ? <FolderOpen size={13} /> : <Folder size={13} />}
                                                        <span>
                                                            {hasChildBudgets
                                                                ? `Abrir Pasta (${orc.childBudgets.length} Orçamentos + Materiais)`
                                                                : `Ver Materiais p/ Comprar (${(orc.materialsToBuy || []).length})`}
                                                        </span>
                                                        {isFolderOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                                    </button>
                                                )}
                                            </div>

                                            <div className="flex justify-between items-end pt-2">
                                                <div className="flex flex-col">
                                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Valor</span>
                                                    <span className="font-black text-lg text-primary tabular-nums">{formatCurrency(orc.total_value)}</span>
                                                </div>
                                                <div className="flex flex-wrap gap-2 justify-end">
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="h-10 w-10 rounded-xl border border-emerald-500/30 text-emerald-600 hover:bg-emerald-500/10"
                                                        onClick={() => handleOpenWhatsAppFollowUp(orc)}
                                                        title="Enviar WhatsApp"
                                                    >
                                                        <MessageSquare size={16} />
                                                    </Button>
                                                    {orc.status !== 'aprovado' ? (
                                                        <Button 
                                                            variant="ghost" 
                                                            size="icon" 
                                                            className="h-10 w-10 rounded-xl border border-emerald-500/50 text-emerald-500"
                                                            onClick={() => {
                                                                if (confirm(`Aprovar projeto e oficializar cliente para "${orc.client_name}"?`)) {
                                                                    handleApproveBudgetWithWorkflow(orc);
                                                                }
                                                            }}
                                                        >
                                                            <CheckCircle2 size={16} />
                                                        </Button>
                                                    ) : (
                                                        <Button 
                                                            variant="ghost" 
                                                            size="icon" 
                                                            className="h-10 w-10 rounded-xl border border-rose-500/50 text-rose-500"
                                                            onClick={() => {
                                                                if (confirm(`Remover aprovação?`)) {
                                                                    cancelBudgetApproval(orc);
                                                                }
                                                            }}
                                                        >
                                                            <RotateCcw size={16} />
                                                        </Button>
                                                    )}
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="h-10 w-10 rounded-xl border border-border/50 text-slate-400"
                                                        onClick={() => handleEditBudget(orc)}
                                                    >
                                                        <Pencil size={16} />
                                                    </Button>
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="h-10 w-10 rounded-xl border border-amber-500/50 text-amber-500 hover:bg-amber-500/10"
                                                        onClick={() => setStockSyncBudget(orc)}
                                                        title="Conciliar Estoque & Lista de Compras"
                                                    >
                                                        <Package size={16} />
                                                    </Button>
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="h-10 w-10 rounded-xl border border-border/50 text-slate-400 hover:text-amber-500 hover:border-amber-500/50 transition-all"
                                                        onClick={() => {
                                                            toast.info("Preparando visualização para impressão...");
                                                            setPrintingBudget({
                                                                ...orc,
                                                                budget_items: (orc.consolidatedBudgetItems && orc.consolidatedBudgetItems.length > 0)
                                                                    ? orc.consolidatedBudgetItems
                                                                    : orc.budget_items
                                                            });
                                                            setPrintingTab('commercial');
                                                        }}
                                                    >
                                                        <Printer size={16} />
                                                    </Button>
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="h-10 w-10 rounded-xl border border-border/50 text-rose-400"
                                                        onClick={() => handleDeleteFolderOrBudget(orc)}
                                                    >
                                                        <Trash2 size={16} />
                                                    </Button>
                                                </div>
                                            </div>

                                            {/* Pasta expandida no Mobile */}
                                            {isFolderOpen && (
                                                <div className="pt-3 border-t border-amber-500/30 space-y-4">
                                                    {hasChildBudgets && (
                                                        <div className="space-y-2 bg-black/40 p-3 rounded-2xl border border-white/10">
                                                            <span className="text-[10px] font-black uppercase text-amber-400 block">
                                                                Orçamentos Separados ({orc.childBudgets.length})
                                                            </span>
                                                            {orc.childBudgets.map((child: any) => {
                                                                const isChildApproved = child.status === 'aprovado';
                                                                return (
                                                                    <div key={child.id} className="flex items-center justify-between text-xs py-2 border-b border-white/5 last:border-0">
                                                                        <div>
                                                                            <div className="flex items-center gap-1.5">
                                                                                <span className="font-black text-white uppercase">{child.project_name}</span>
                                                                                {isChildApproved && (
                                                                                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 uppercase">
                                                                                        ✓ Fechado
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            <span className={cn("text-[10px] font-bold", isChildApproved ? "text-emerald-400" : "text-amber-400")}>
                                                                                {formatCurrency(child.total_value)}
                                                                            </span>
                                                                        </div>
                                                                        <div className="flex items-center gap-1">
                                                                            {!isChildApproved ? (
                                                                                <Button
                                                                                    size="sm"
                                                                                    className="h-7 px-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-[9px] uppercase"
                                                                                    onClick={() => {
                                                                                        if (confirm(`Fechar apenas o ambiente "${child.project_name}" de ${orc.client_name} (${formatCurrency(child.total_value)})?`)) {
                                                                                            handleApproveSingleChildInFolder(child, orc);
                                                                                        }
                                                                                    }}
                                                                                >
                                                                                    ✓ Fechar
                                                                                </Button>
                                                                            ) : (
                                                                                <Button
                                                                                    variant="ghost"
                                                                                    size="icon"
                                                                                    className="h-7 w-7 text-rose-400"
                                                                                    onClick={() => {
                                                                                        if (confirm(`Desfazer fechamento de "${child.project_name}"?`)) {
                                                                                            handleCancelSingleChildInFolder(child, orc);
                                                                                        }
                                                                                    }}
                                                                                >
                                                                                    <RotateCcw size={12} />
                                                                                </Button>
                                                                            )}
                                                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-300" onClick={() => handleEditBudget(child)}>
                                                                                <Pencil size={13} />
                                                                            </Button>
                                                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-emerald-400" onClick={() => { setPrintingBudget(child); setPrintingTab('commercial'); }}>
                                                                                <FileText size={13} />
                                                                            </Button>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}

                                                    <div className="space-y-2 bg-black/40 p-3 rounded-2xl border border-white/10">
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-[10px] font-black uppercase text-emerald-400">
                                                                Materiais p/ Comprar ({(orc.materialsToBuy || []).length})
                                                            </span>
                                                            <Button size="sm" variant="outline" onClick={() => handleCopyFolderMaterials(orc)} className="h-7 px-2 text-[10px] font-black uppercase border-white/15">
                                                                <Copy size={11} className="mr-1" /> Copiar
                                                            </Button>
                                                        </div>
                                                        <div className="max-h-52 overflow-y-auto divide-y divide-white/5">
                                                            {(orc.materialsToBuy || []).map((mat: any, i: number) => (
                                                                <div key={i} className="py-2 flex justify-between items-center text-xs gap-2">
                                                                    <span className="font-bold text-white truncate uppercase text-[11px]">{mat.name}</span>
                                                                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black text-[10px] shrink-0">
                                                                        {mat.quantity} {mat.unit}
                                                                    </span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {budgets.length === 0 && !loading && (
                                <div className="py-20 text-center text-muted-foreground italic uppercase text-[10px] font-black tracking-widest opacity-40">
                                    Nenhum orçamento encontrado
                                </div>
                            )}
                                </>
                            )}
                        </CardContent>
                    </Card>

                    {/* Barra de Ações Flutuante para Orçamentos Selecionados */}
                    {selectedBudgetIds.length > 0 && (
                        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] bg-slate-950/95 text-white border border-amber-500/40 rounded-full px-6 py-3.5 shadow-2xl backdrop-blur-md flex flex-wrap items-center justify-center gap-3 animate-in slide-in-from-bottom-6 duration-300">
                            <div className="flex items-center gap-2 pr-2 border-r border-white/10">
                                <span className="flex h-6 w-6 rounded-full bg-amber-500 text-slate-950 font-black text-xs items-center justify-center">
                                    {selectedBudgetIds.length}
                                </span>
                                <span className="text-xs font-bold text-slate-200">
                                    {selectedBudgetIds.length === 1 ? '1 selecionado' : `${selectedBudgetIds.length} selecionados`}
                                </span>
                                <span className="text-xs font-black text-amber-400 ml-1">
                                    ({formatCurrency(selectedBudgetsTotal)})
                                </span>
                            </div>

                            <div className="flex items-center gap-2">
                                <Button
                                    size="sm"
                                    onClick={() => handleOpenUnifiedPrint(selectedBudgetsList)}
                                    className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs uppercase tracking-wider rounded-full px-4 h-9 shadow-md flex items-center gap-1.5"
                                >
                                    <FileText size={14} />
                                    Gerar PDF Unificado ({selectedBudgetIds.length})
                                </Button>

                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleOpenMergeModalWithBudgets(selectedBudgetsList)}
                                    className="border-white/20 hover:bg-white/10 text-white font-black text-xs uppercase tracking-wider rounded-full px-4 h-9 flex items-center gap-1.5"
                                >
                                    <FolderPlus size={14} />
                                    Juntar em 1 Pasta
                                </Button>

                                <button
                                    onClick={() => setSelectedBudgetIds([])}
                                    className="p-1.5 text-slate-400 hover:text-white rounded-full hover:bg-white/10 transition-colors ml-1"
                                    title="Limpar seleção"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        </div>
                    )}
                </>
            ) : (
                <Card className="executive-card border-metallic shadow-2xl overflow-hidden rounded-[2.5rem]">
                    <CardHeader className="p-6 sm:p-8 border-b border-white/[0.08] space-y-5 bg-white/[0.02]">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-primary/15 rounded-2xl text-primary border border-primary/25 shadow-sm">
                                    <Package className="h-6 w-6" />
                                </div>
                                <div className="space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2.5">
                                        <CardTitle className="text-lg font-black uppercase tracking-tighter text-foreground">Catálogo de Materiais</CardTitle>
                                        <Badge className="bg-primary/15 text-primary border border-primary/30 text-[10px] font-mono font-black uppercase tracking-wider px-2.5 py-0.5">
                                            {filteredCatalogTabMaterials.length} de {allMaterials.length} itens
                                        </Badge>
                                    </div>
                                    <p className="text-[9px] text-muted-foreground font-bold uppercase tracking-[0.2em] opacity-75">Gerencie os preços base, categorias e fornecedores para cálculo automático</p>
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
                                <div className="relative flex-1 sm:w-72">
                                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
                                    <Input
                                        placeholder="Buscar material, categoria ou fornecedor..."
                                        value={catalogTabSearch}
                                        onChange={(e) => setCatalogTabSearch(e.target.value)}
                                        className="pl-10 pr-8 h-11 rounded-2xl bg-white/[0.04] border-white/10 text-xs font-medium text-foreground focus-visible:ring-primary/30"
                                    />
                                    {catalogTabSearch && (
                                        <button
                                            type="button"
                                            onClick={() => setCatalogTabSearch("")}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted-foreground hover:text-white hover:bg-white/10"
                                            title="Limpar busca"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>

                                <Dialog open={isNewMaterialDialogOpen} onOpenChange={setIsNewMaterialDialogOpen}>
                                    <DialogTrigger asChild>
                                        <Button className="bg-primary hover:bg-primary/90 text-primary-foreground font-black uppercase tracking-widest text-[10px] px-6 h-11 rounded-2xl shadow-lg shadow-primary/15 gap-2 shrink-0">
                                            <Plus className="h-4 w-4" />
                                            Novo Item
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-[425px] rounded-[2rem] border border-amber-500/25 shadow-2xl">
                                        <DialogHeader>
                                            <DialogTitle className="text-2xl font-black uppercase tracking-tighter text-primary">Novo Material/Serviço</DialogTitle>
                                        </DialogHeader>
                                        <div className="grid gap-6 py-6">
                                            <div className="space-y-2">
                                                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Nome do Item</Label>
                                                <Input value={newMaterial.name} onChange={e => setNewMaterial({ ...newMaterial, name: e.target.value })} placeholder="Ex: Dobradiça Especial" className="rounded-2xl h-12 bg-white/5 border-white/10 text-foreground font-bold" />
                                            </div>
                                            <div className="grid grid-cols-2 gap-4">
                                                <div className="space-y-2">
                                                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Categoria</Label>
                                                    <Select 
                                                        value={newMaterial.category} 
                                                        onValueChange={val => setNewMaterial({ ...newMaterial, category: val })}
                                                    >
                                                        <SelectTrigger className="w-full h-12 rounded-2xl border-white/10 bg-white/5 px-4 text-xs font-bold uppercase text-foreground shadow-sm focus:ring-2 focus:ring-primary/20">
                                                            <SelectValue placeholder="Selecione" />
                                                        </SelectTrigger>
                                                        <SelectContent className="rounded-2xl border border-white/10 shadow-2xl">
                                                            {["MDF", "FITAS", "ACABAMENTO", "ACESSORIOS", "FERRAGENS", "FIXACAO", "SUPRIMENTOS", "OUTROS", "SERVICOS"].map(cat => (
                                                                <SelectItem key={cat} value={cat} className="font-black uppercase text-[10px] py-3">{cat}</SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="space-y-2">
                                                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Unidade</Label>
                                                    <Input value={newMaterial.unit} onChange={e => setNewMaterial({ ...newMaterial, unit: e.target.value })} placeholder="Ex: UNIDADE, M2" className="rounded-2xl h-12 bg-white/5 border-white/10 text-foreground font-bold" />
                                                </div>
                                                <div className="space-y-2 col-span-2">
                                                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Fornecedor</Label>
                                                    <Select 
                                                        value={newMaterial.supplier} 
                                                        onValueChange={val => setNewMaterial({ ...newMaterial, supplier: val })}
                                                    >
                                                        <SelectTrigger className="w-full h-12 rounded-2xl border-white/10 bg-white/5 px-4 text-xs font-bold uppercase text-foreground shadow-sm focus:ring-2 focus:ring-primary/20">
                                                            <SelectValue placeholder="Selecione" />
                                                        </SelectTrigger>
                                                        <SelectContent className="rounded-2xl border border-white/10 shadow-2xl">
                                                            {["CHM Morais", "BRUTA", "EXTERNO", "OUTROS"].map(sup => (
                                                                <SelectItem key={sup} value={sup} className="font-black uppercase text-[10px] py-3">{sup}</SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Preço Unitário (R$)</Label>
                                                <Input type="number" step="0.01" value={newMaterial.unit_price} onChange={e => setNewMaterial({ ...newMaterial, unit_price: parseFloat(e.target.value) || 0 })} className="rounded-2xl h-12 bg-white/5 border-white/10 font-bold text-foreground" />
                                            </div>
                                        </div>
                                        <DialogFooter>
                                            <Button variant="ghost" onClick={() => setIsNewMaterialDialogOpen(false)} className="rounded-xl font-black uppercase text-[10px]">Cancelar</Button>
                                            <Button onClick={handleAddMaterial} className="bg-primary rounded-xl font-black uppercase text-[10px] px-8 h-12">Adicionar ao Catálogo</Button>
                                        </DialogFooter>
                                    </DialogContent>
                                </Dialog>
                            </div>
                        </div>

                        {/* Filtros Rápidos por Fornecedor e Categoria */}
                        <div className="flex flex-col gap-3 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[9px] font-mono font-black uppercase tracking-widest text-muted-foreground mr-1">
                                    Fornecedor:
                                </span>
                                {([
                                    { key: "TODOS", label: "Todos" },
                                    { key: "CHM", label: "CHM Morais / CED" },
                                    { key: "BRUTA", label: "BRUTA" },
                                    { key: "OUTROS", label: "Outros" },
                                ] as const).map((sup) => (
                                    <button
                                        key={sup.key}
                                        type="button"
                                        onClick={() => setCatalogTabSupplier(sup.key)}
                                        className={cn(
                                            "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border",
                                            catalogTabSupplier === sup.key
                                                ? sup.key === "CHM"
                                                    ? "bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm"
                                                    : sup.key === "BRUTA"
                                                    ? "bg-orange-500 text-slate-950 border-orange-400 shadow-sm"
                                                    : "bg-primary text-primary-foreground border-primary shadow-sm"
                                                : "bg-white/[0.03] text-muted-foreground border-white/10 hover:text-foreground hover:bg-white/[0.07]"
                                        )}
                                    >
                                        {sup.label}
                                    </button>
                                ))}
                            </div>

                            <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar pb-1">
                                <span className="text-[9px] font-mono font-black uppercase tracking-widest text-muted-foreground mr-1 shrink-0">
                                    Categoria:
                                </span>
                                {["TODAS", "MDF", "FITAS", "ACABAMENTO", "ACESSORIOS", "FERRAGENS", "FIXACAO", "SUPRIMENTOS", "OUTROS", "SERVICOS"].map((cat) => (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => setCatalogTabCategory(cat)}
                                        className={cn(
                                            "px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border shrink-0",
                                            catalogTabCategory === cat
                                                ? "bg-amber-500/20 text-amber-300 border-amber-400/50 shadow-sm"
                                                : "bg-black/25 text-muted-foreground border-white/10 hover:text-foreground hover:bg-white/[0.06]"
                                        )}
                                    >
                                        {cat === "TODAS" ? "Todas" : cat}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </CardHeader>

                    <CardContent className="p-0">
                        {/* Visão Mobile e Tablet Vertical: Cards Executivos */}
                        <div className="md:hidden divide-y divide-white/[0.06]">
                            {filteredCatalogTabMaterials.map((mat) => (
                                <div key={mat.id} className="p-4 space-y-3 hover:bg-white/[0.02] transition-colors">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest border-white/15 bg-white/[0.03]">
                                                    {mat.category}
                                                </Badge>
                                                {isCHM(mat.supplier) ? (
                                                    <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[9px] font-black uppercase tracking-widest">
                                                        {mat.supplier}
                                                    </Badge>
                                                ) : isBRUTA(mat.supplier) ? (
                                                    <Badge className="bg-orange-500/15 text-orange-400 border border-orange-500/30 text-[9px] font-black uppercase tracking-widest">
                                                        {mat.supplier}
                                                    </Badge>
                                                ) : (
                                                    <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest opacity-70 border-white/10">
                                                        {mat.supplier || "Outros"}
                                                    </Badge>
                                                )}
                                            </div>
                                            <h4 className="font-black uppercase text-xs text-foreground leading-snug">
                                                {mat.name}
                                            </h4>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="h-9 w-9 rounded-xl text-primary bg-primary/10 border border-primary/20"
                                                onClick={() => {
                                                    setEditingMaterial(mat);
                                                    setIsEditMaterialDialogOpen(true);
                                                }}
                                                title="Editar item"
                                            >
                                                <Pencil size={14} />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="h-9 w-9 rounded-xl text-rose-400 bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/20"
                                                onClick={(e) => handlePermanentDeleteCatalogItem(e, mat)}
                                                title="Excluir item (15s para desfazer)"
                                            >
                                                <Trash2 size={14} />
                                            </Button>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.05]">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                            Unidade: <strong className="text-slate-200">{mat.unit}</strong>
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] font-black uppercase text-muted-foreground">R$</span>
                                            <Input
                                                key={`${mat.id}-${mat.unit_price}-mob`}
                                                type="number"
                                                step="0.01"
                                                defaultValue={mat.unit_price}
                                                onBlur={(e) => {
                                                    const val = parseFloat(e.target.value);
                                                    if (!isNaN(val) && val !== mat.unit_price) {
                                                        updateMaterial(mat.id, { unit_price: val });
                                                    }
                                                }}
                                                className="w-28 h-9 rounded-xl text-right font-black border-white/15 bg-black/30 text-primary text-xs"
                                            />
                                        </div>
                                    </div>
                                </div>
                            ))}

                            {filteredCatalogTabMaterials.length === 0 && (
                                <div className="py-16 text-center text-muted-foreground text-xs font-bold uppercase tracking-widest opacity-60">
                                    Nenhum material encontrado para este filtro
                                </div>
                            )}
                        </div>

                        {/* Visão Desktop: Tabela Executiva */}
                        <div className="hidden md:block overflow-x-auto webkit-overflow-scrolling-touch">
                            <table className="w-full text-xs min-w-[600px]">
                                <thead>
                                    <tr className="bg-white/[0.03] text-muted-foreground h-16 border-b border-white/[0.06]">
                                        <th className="px-8 text-left font-black uppercase tracking-[0.1em] text-[10px]">Categoria</th>
                                        <th className="px-8 text-left font-black uppercase tracking-[0.1em] text-[10px]">Nome do Material</th>
                                        <th className="px-8 text-left font-black uppercase tracking-[0.1em] text-[10px]">Fornecedor</th>
                                        <th className="px-8 text-center font-black uppercase tracking-[0.1em] text-[10px]">Unidade</th>
                                        <th className="px-8 text-right font-black uppercase tracking-[0.1em] text-[10px]">Preço Unitário (R$)</th>
                                        <th className="px-8 text-right font-black uppercase tracking-[0.1em] text-[10px]">Ações</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/[0.05]">
                                    {filteredCatalogTabMaterials.map((mat) => (
                                        <tr key={mat.id} className="hover:bg-white/[0.03] transition-all group">
                                            <td className="px-8 py-5">
                                                <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest border-white/15 bg-white/[0.02]">{mat.category}</Badge>
                                            </td>
                                            <td className="px-8 py-5 font-black uppercase text-[12px] text-foreground">{mat.name}</td>
                                            <td className="px-8 py-5">
                                                {isCHM(mat.supplier) ? (
                                                    <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[9px] font-black uppercase tracking-widest">{mat.supplier}</Badge>
                                                ) : isBRUTA(mat.supplier) ? (
                                                    <Badge className="bg-orange-500/15 text-orange-400 border border-orange-500/30 text-[9px] font-black uppercase tracking-widest">{mat.supplier}</Badge>
                                                ) : (
                                                    <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest opacity-70 border-white/15">{mat.supplier || "Outros"}</Badge>
                                                )}
                                            </td>
                                            <td className="px-8 py-5 text-center font-bold text-muted-foreground">{mat.unit}</td>
                                            <td className="px-8 py-5 text-right font-black text-sm text-primary">
                                                <Input
                                                    key={`${mat.id}-${mat.unit_price}`}
                                                    type="number"
                                                    step="0.01"
                                                    defaultValue={mat.unit_price}
                                                    onBlur={(e) => {
                                                        const val = parseFloat(e.target.value);
                                                        if (!isNaN(val) && val !== mat.unit_price) {
                                                            updateMaterial(mat.id, { unit_price: val });
                                                        }
                                                    }}
                                                    className="w-32 ml-auto h-10 rounded-xl text-right font-black border-white/10 bg-black/20 hover:border-primary/40 focus:bg-black/40 text-foreground"
                                                />
                                            </td>
                                            <td className="px-8 py-5 text-right">
                                                <div className="flex justify-end gap-2">
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="h-10 w-10 text-primary hover:bg-primary/10 transition-all shadow-sm border border-primary/15 rounded-xl"
                                                        onClick={() => {
                                                            setEditingMaterial(mat);
                                                            setIsEditMaterialDialogOpen(true);
                                                        }}
                                                        title="Editar material"
                                                    >
                                                        <Pencil size={16} />
                                                    </Button>
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="h-10 w-10 text-muted-foreground hover:text-rose-400 hover:bg-rose-500/15 hover:border-rose-500/30 border border-white/10 rounded-xl transition-colors"
                                                        onClick={(e) => handlePermanentDeleteCatalogItem(e, mat)}
                                                        title="Excluir permanentemente (15s para voltar)"
                                                    >
                                                        <Trash2 size={16} />
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                    {filteredCatalogTabMaterials.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="py-16 text-center text-muted-foreground text-xs font-bold uppercase tracking-widest opacity-60">
                                                Nenhum material encontrado para este filtro
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </CardContent>
                </Card>
            )}

            <Dialog open={isEditMaterialDialogOpen} onOpenChange={setIsEditMaterialDialogOpen}>
                <DialogContent className="sm:max-w-[425px] rounded-[2rem] border border-amber-500/25 shadow-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-2xl font-black uppercase tracking-tighter text-primary">Editar Item</DialogTitle>
                    </DialogHeader>
                    {editingMaterial && (
                        <div className="grid gap-6 py-6">
                            <div className="space-y-2">
                                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Nome do Item</Label>
                                <Input value={editingMaterial.name} onChange={e => setEditingMaterial({ ...editingMaterial, name: e.target.value })} className="rounded-2xl h-12 bg-white/5 border-white/10 text-foreground font-bold" />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Categoria</Label>
                                    <Select 
                                        value={editingMaterial.category} 
                                        onValueChange={val => setEditingMaterial({ ...editingMaterial, category: val })}
                                    >
                                        <SelectTrigger className="w-full h-12 rounded-2xl border-white/10 bg-white/5 px-4 text-xs font-bold uppercase text-foreground">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent className="rounded-2xl border border-white/10 shadow-2xl">
                                            {["MDF", "FITAS", "ACABAMENTO", "ACESSORIOS", "FERRAGENS", "FIXACAO", "SUPRIMENTOS", "OUTROS", "SERVICOS"].map(cat => (
                                                <SelectItem key={cat} value={cat} className="font-black uppercase text-[10px] py-3">{cat}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Fornecedor</Label>
                                    <Select 
                                        value={editingMaterial.supplier} 
                                        onValueChange={val => setEditingMaterial({ ...editingMaterial, supplier: val })}
                                    >
                                        <SelectTrigger className="w-full h-12 rounded-2xl border-white/10 bg-white/5 px-4 text-xs font-bold uppercase text-foreground">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent className="rounded-2xl border border-white/10 shadow-2xl">
                                            {["CHM Morais", "BRUTA", "EXTERNO", "OUTROS"].map(sup => (
                                                <SelectItem key={sup} value={sup} className="font-black uppercase text-[10px] py-3">{sup}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2 col-span-2">
                                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Unidade</Label>
                                    <Input value={editingMaterial.unit} onChange={e => setEditingMaterial({ ...editingMaterial, unit: e.target.value })} className="rounded-2xl h-12 bg-white/5 border-white/10 text-foreground font-bold" />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Preço Unitário (R$)</Label>
                                <Input type="number" step="0.01" value={editingMaterial.unit_price} onChange={e => setEditingMaterial({ ...editingMaterial, unit_price: parseFloat(e.target.value) || 0 })} className="rounded-2xl h-12 bg-white/5 border-white/10 font-bold text-foreground" />
                            </div>
                        </div>
                    )}
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setIsEditMaterialDialogOpen(false)} className="rounded-xl font-black uppercase text-[10px]">Cancelar</Button>
                        <Button onClick={handleUpdateMaterial} className="bg-primary rounded-xl font-black uppercase text-[10px] px-8 h-12">Salvar Alterações</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-4">
                <Card className="p-6 sm:p-8 executive-card border-metallic rounded-3xl flex items-start gap-4 relative overflow-hidden">
                    <div className="p-3 bg-primary/15 border border-primary/30 rounded-2xl text-primary shrink-0">
                        <TrendingUp className="h-6 w-6" />
                    </div>
                    <div className="space-y-2.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="font-black text-primary text-xs uppercase tracking-[0.2em]">Ponto de Equilíbrio Operacional</h4>
                            <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30">
                                {breakEvenStats.pct}% no mês
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-300 font-semibold leading-relaxed">
                            Com sua diária operacional em <strong className="text-white">{formatCurrency(breakEvenStats.dailyCost)}/dia</strong> ({formatCurrency(breakEvenStats.monthlyFixedCost)}/mês em 22 dias úteis), a meta de aprovação mensal para cobrir estrutura + insumos é de <strong className="text-primary">{formatCurrency(breakEvenStats.targetRevenue)}</strong>.
                        </p>
                        <div className="space-y-1 pt-0.5">
                            <div className="flex justify-between text-[10px] font-mono font-bold text-muted-foreground">
                                <span>Aprovado neste mês: <strong className="text-emerald-400">{formatCurrency(breakEvenStats.approvedThisMonth)}</strong></span>
                                <span>Meta: {formatCurrency(breakEvenStats.targetRevenue)}</span>
                            </div>
                            <div className="w-full h-1.5 bg-white/[0.06] rounded-full overflow-hidden">
                                <div
                                    className={cn(
                                        "h-full rounded-full transition-all duration-700",
                                        breakEvenStats.pct >= 100 ? "bg-emerald-500" : "bg-gradient-to-r from-amber-500 to-primary"
                                    )}
                                    style={{ width: `${breakEvenStats.pct}%` }}
                                />
                            </div>
                        </div>
                    </div>
                </Card>

                <Card className="p-6 sm:p-8 executive-card border-metallic rounded-3xl flex items-start gap-4 relative overflow-hidden">
                    <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl text-emerald-400 shrink-0">
                        <Calculator className="h-6 w-6" />
                    </div>
                    <div className="space-y-2">
                        <h4 className="font-black text-emerald-400 text-xs uppercase tracking-[0.2em]">Dica de Lucratividade & Conversão</h4>
                        <p className="text-[11px] text-slate-300 font-semibold leading-relaxed">
                            Orçamentos com mais de <strong className="text-white">6 dias sem retorno</strong> perdem até 60% de chance de fechamento. Use o filtro <strong className="text-amber-400">Follow-up (3d+)</strong> acima e o botão rápido de WhatsApp para aquecer propostas abertas nas primeiras 48h.
                        </p>
                    </div>
                </Card>
            </div>

            {printingBudget && (
                <BudgetPrintView 
                    budget={printingBudget} 
                    initialTab={printingTab}
                    onClose={() => setPrintingBudget(null)} 
                    onSave={handleSaveFromPrintView}
                    budgetNumber={getBudgetNumber(printingBudget)}
                />
            )}

            {/* Modal de Unificação / Mesclagem de Orçamentos */}
            <Dialog open={isMergeDialogOpen} onOpenChange={setIsMergeDialogOpen}>
                <DialogContent className="max-w-lg bg-slate-900 border border-amber-500/30 text-white rounded-3xl p-6 shadow-2xl">
                    <DialogHeader>
                        <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-black">
                                <FolderPlus size={20} />
                            </div>
                            <div>
                                <DialogTitle className="text-lg font-black uppercase text-white">
                                    Juntar Orçamentos em 1 Pasta
                                </DialogTitle>
                                <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                                    {budgetsToMerge.length} ambientes selecionados • Ficarão agrupados dentro da pasta
                                </p>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-4 py-2">
                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-slate-300 uppercase">Nome do Cliente</Label>
                            <Input
                                value={mergeClientName}
                                onChange={(e) => setMergeClientName(e.target.value)}
                                className="bg-white/5 border-white/10 text-white rounded-xl text-sm"
                                placeholder="Nome do cliente..."
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-slate-300 uppercase">Nome do Projeto / Pasta</Label>
                            <Input
                                value={mergeProjectName}
                                onChange={(e) => setMergeProjectName(e.target.value)}
                                className="bg-white/5 border-white/10 text-white rounded-xl text-sm"
                                placeholder="Ex: Obra Completa (Quarto, Cozinha...)"
                            />
                        </div>

                        {/* Relação dos Ambientes que serão mesclados */}
                        <div className="bg-white/5 rounded-2xl p-4 border border-white/10 space-y-2">
                            <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 block">
                                Orçamentos separados que ficarão dentro desta pasta:
                            </span>
                            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                                {budgetsToMerge.map((b, idx) => (
                                    <div key={b.id || idx} className="flex justify-between items-center text-xs py-1 px-2 rounded-lg bg-white/5">
                                        <span className="font-bold text-slate-200 uppercase truncate flex-1">{b.project_name || "Ambiente"}</span>
                                        <span className="font-black text-amber-400 ml-2">{formatCurrency(b.total_value)}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="pt-2 border-t border-white/10 flex justify-between items-center text-xs font-black">
                                <span className="text-slate-300 uppercase">Valor Total Somado:</span>
                                <span className="text-sm text-emerald-400 font-black">
                                    {formatCurrency(budgetsToMerge.reduce((acc, b) => acc + (Number(b.total_value) || 0), 0))}
                                </span>
                            </div>
                        </div>

                        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300 font-medium leading-relaxed">
                            Na lista principal ficará <strong>apenas 1 pasta</strong>. Ao clicar nela, você verá os <strong>{budgetsToMerge.length} orçamentos separados</strong> e a <strong>lista somada dos materiais para comprar</strong>.
                        </div>
                    </div>

                    <DialogFooter className="gap-2 sm:gap-0 pt-2">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setIsMergeDialogOpen(false)}
                            className="rounded-xl text-slate-400 hover:text-white hover:bg-white/5"
                        >
                            Cancelar
                        </Button>
                        <Button
                            type="button"
                            disabled={isMerging}
                            onClick={handleConfirmMerge}
                            className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black uppercase text-xs tracking-wider rounded-xl shadow-lg shadow-amber-500/20"
                        >
                            {isMerging ? "Criando Pasta..." : "Confirmar e Criar Pasta"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Modal de Conciliação de Estoque & Lista de Compras */}
            {stockSyncBudget && (
                <BudgetStockSyncDialog
                    open={!!stockSyncBudget}
                    onOpenChange={(open) => !open && setStockSyncBudget(null)}
                    budget={stockSyncBudget}
                />
            )}

            {/* Modal de Oficialização de Cliente, OS na Fábrica & Fechamento */}
            {closedWorkflowSale && (
                <SaleClosedWorkflowDialog
                    open={isClosedWorkflowOpen}
                    onOpenChange={setIsClosedWorkflowOpen}
                    sale={closedWorkflowSale}
                    onWorkflowCompleted={() => {
                        refreshBudgets();
                    }}
                />
            )}

            {/* Modal de Disparo Rápido de WhatsApp / Follow-up */}
            {whatsAppBudget && (
                <WhatsAppQuickDialog
                    open={isWhatsAppOpen}
                    onOpenChange={(open) => {
                        setIsWhatsAppOpen(open);
                        if (!open) setWhatsAppBudget(null);
                    }}
                    clientName={whatsAppBudget.clientName}
                    clientPhone={whatsAppBudget.clientPhone}
                    projectName={whatsAppBudget.projectName}
                    totalValue={whatsAppBudget.totalValue}
                    deliveryDate={whatsAppBudget.deliveryDate}
                    context="follow_up"
                />
            )}
            {/* Botão Flutuante de Retorno (15s) caso o modal seja fechado logo após excluir um item */}
            {!isDialogOpen && deletedCatalogUndoQueue.length > 0 && (() => {
                const latestUndo = deletedCatalogUndoQueue[0];
                const remainingMs = Math.max(0, latestUndo.expiresAt - undoClockNow);
                const remainingSec = Math.min(15, Math.max(1, Math.ceil(remainingMs / 1000)));
                const progressPct = Math.min(100, Math.max(0, (remainingMs / CATALOG_UNDO_DURATION_MS) * 100));

                return (
                    <div className="fixed bottom-6 right-6 z-[95] max-w-md bg-zinc-950/95 text-white border border-amber-500/50 rounded-2xl p-4 shadow-2xl backdrop-blur-xl overflow-hidden animate-in slide-in-from-bottom-5 duration-200">
                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-black uppercase text-white truncate">
                                        "{latestUndo.material.name}" excluído
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-black bg-amber-500/20 text-amber-300 border border-amber-500/35 shrink-0">
                                        {remainingSec}s
                                    </span>
                                </div>
                                <p className="text-[10px] text-slate-400 mt-0.5">
                                    Clique em Voltar para recuperar este item no catálogo.
                                </p>
                            </div>
                            <Button
                                type="button"
                                size="sm"
                                disabled={isRestoringCatalogItem}
                                onClick={() => handleUndoDeleteCatalogItem(latestUndo.uid)}
                                className="h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black uppercase text-[11px] gap-1.5 shrink-0"
                            >
                                <RotateCcw className="h-3.5 w-3.5 stroke-[2.5]" />
                                Voltar ({remainingSec}s)
                            </Button>
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/5">
                            <div
                                className="h-full bg-amber-500 transition-all duration-200 ease-linear"
                                style={{ width: `${progressPct}%` }}
                            />
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default Orcamento;
