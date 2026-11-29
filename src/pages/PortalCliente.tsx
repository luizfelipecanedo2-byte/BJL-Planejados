import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
    Phone,
    Lock,
    ShieldCheck,
    CheckCircle2,
    Clock,
    Hammer,
    Sparkles,
    Calendar,
    ArrowLeft,
    LogOut,
    MessageCircle,
    Package,
    Layers,
    Camera,
    Search,
    ChevronRight,
    AlertCircle,
    Loader2,
    Eye,
    X,
} from "lucide-react";
import {
    DEFAULT_OS_STAGES,
    OSStageConfig,
    ServiceStatus,
    parseOSAttachment,
    OSAttachmentItem,
} from "@/types/serviceOrder";
import { buildOrderedOSStages, sanitizeStageList } from "@/hooks/useOSStages";
import {
    fetchCloudOSPhonesMap,
    formatPhoneBR,
    getClientStageInfo,
    normalizePhoneDigits,
    phonesMatch,
    resolvePhoneFromMap,
} from "@/lib/clientPortalUtils";
import { useCompanySettings } from "@/hooks/useCompanySettings";

interface PortalOrderData {
    id: string;
    ticketNumber: string;
    client: string;
    clientPhone: string;
    type: string;
    action: string;
    status: ServiceStatus;
    openDate: Date;
    forecastDate: Date;
    completionDate?: Date;
    attachments: OSAttachmentItem[];
    customStages: OSStageConfig[];
    environments: Array<{
        name: string;
        total: number;
        completed: number;
        percentage: number;
        isDone: boolean;
    }>;
}

const SESSION_VERIFIED_PHONE_KEY = "bjl_portal_verified_phone_v1";

const PortalCliente: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { settings } = useCompanySettings();

    const osParam = (searchParams.get("os") || "").trim();

    const [loadingData, setLoadingData] = useState(true);
    const [allOrders, setAllOrders] = useState<PortalOrderData[]>([]);

    // Campos de Login / Validação do Cliente
    const [phoneInput, setPhoneInput] = useState<string>(() => {
        return sessionStorage.getItem(SESSION_VERIFIED_PHONE_KEY) || "";
    });
    const [osFilterInput, setOsFilterInput] = useState<string>(osParam);
    const [verifiedPhone, setVerifiedPhone] = useState<string | null>(() => {
        return sessionStorage.getItem(SESSION_VERIFIED_PHONE_KEY) || null;
    });
    const [authError, setAuthError] = useState<string | null>(null);
    const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
    const [lightboxPhoto, setLightboxPhoto] = useState<OSAttachmentItem | null>(null);

    useEffect(() => {
        if (osParam) {
            setOsFilterInput(osParam);
        }
    }, [osParam]);

    const parseDateSafe = (dateStr: any): Date => {
        if (!dateStr) return new Date();
        const d = new Date(dateStr);
        if (!isNaN(d.getTime())) return d;
        const d2 = new Date(dateStr + (String(dateStr).includes("T") ? "" : "T12:00:00"));
        return isNaN(d2.getTime()) ? new Date() : d2;
    };

    useEffect(() => {
        const loadPortalData = async () => {
            setLoadingData(true);
            try {
                const [ordersRes, clientsRes, salesRes, tasksRes, customStagesRes, phonesMap] =
                    await Promise.all([
                        supabase
                            .from("service_orders")
                            .select("*, clients(phone, address, city, state)")
                            .order("created_at", { ascending: false }),
                        supabase.from("clients").select("id, name, phone"),
                        supabase.from("sales").select("client_name, client_phone"),
                        supabase.from("tasks").select("service_order_id, project_name, environment_name, status"),
                        supabase
                            .from("api_settings")
                            .select("key_value")
                            .eq("key_name", "os_per_order_custom_stages")
                            .maybeSingle(),
                        fetchCloudOSPhonesMap(),
                    ]);

                const ordersRaw = ordersRes.data || [];
                const clientsList = clientsRes.data || [];
                const salesList = salesRes.data || [];
                const tasksList = tasksRes.data || [];

                let customStagesMap: Record<string, OSStageConfig[]> = {};
                if (customStagesRes.data?.key_value) {
                    try {
                        const parsed = JSON.parse(customStagesRes.data.key_value);
                        if (parsed && typeof parsed === "object") {
                            customStagesMap = parsed;
                        }
                    } catch {
                        // ignore
                    }
                }

                // Mapa auxiliar de telefones por nome de cliente (clients + sales)
                const clientNamePhoneMap = new Map<string, string>();
                for (const s of salesList) {
                    const cName = (s.client_name || "").trim().toLowerCase();
                    const cPhone = (s.client_phone || "").trim();
                    if (cName && normalizePhoneDigits(cPhone).length >= 8) {
                        clientNamePhoneMap.set(cName, cPhone);
                    }
                }
                for (const c of clientsList) {
                    const cName = (c.name || "").trim().toLowerCase();
                    const cPhone = (c.phone || "").trim();
                    if (cName && normalizePhoneDigits(cPhone).length >= 8) {
                        clientNamePhoneMap.set(cName, cPhone);
                    }
                }

                const mapped: PortalOrderData[] = ordersRaw.map((o: any) => {
                    const fkPhone = (o.clients as any)?.phone || "";
                    const clientNameClean = (o.client || "").trim().toLowerCase();
                    const fallbackByName = clientNamePhoneMap.get(clientNameClean) || "";

                    const resolvedPhone =
                        resolvePhoneFromMap(phonesMap, {
                            id: o.id,
                            ticketNumber: o.ticket_number,
                            client: o.client,
                            clientPhone: fkPhone,
                        }) || fallbackByName;

                    // Progresso por ambiente das tarefas vinculadas à OS
                    const orderTasks = tasksList.filter((t: any) => {
                        if (t.service_order_id === o.id) return true;
                        const projName = (t.project_name || "").trim().toLowerCase();
                        const ticketNum = (o.ticket_number || "").trim().toLowerCase();
                        if (projName === clientNameClean && clientNameClean) return true;
                        if (ticketNum && projName.includes(ticketNum)) return true;
                        return false;
                    });

                    const envGroups: Record<string, { total: number; completed: number }> = {};
                    orderTasks.forEach((t: any) => {
                        const env = (t.environment_name || "").trim();
                        if (!env) return;
                        if (!envGroups[env]) envGroups[env] = { total: 0, completed: 0 };
                        envGroups[env].total += 1;
                        if (t.status === "completed") envGroups[env].completed += 1;
                    });

                    const environments = Object.entries(envGroups).map(([name, st]) => ({
                        name,
                        total: st.total,
                        completed: st.completed,
                        percentage: Math.round((st.completed / st.total) * 100),
                        isDone: st.completed === st.total,
                    }));

                    const rawAtts: string[] = Array.isArray(o.attachments) ? o.attachments : [];
                    const parsedAtts = rawAtts
                        .map(parseOSAttachment)
                        .filter((att) => Boolean(att.url && att.clientVisible));

                    const orderCustom = sanitizeStageList(customStagesMap[o.id] || []);

                    return {
                        id: o.id,
                        ticketNumber: o.ticket_number || "S/N",
                        client: o.client || "Cliente BJL",
                        clientPhone: resolvedPhone,
                        type: o.type || "Fabricação",
                        action: o.action || "Móveis Planejados Sob Medida",
                        status: (o.status as ServiceStatus) || "Plano de corte",
                        openDate: parseDateSafe(o.open_date),
                        forecastDate: parseDateSafe(o.forecast_date),
                        completionDate: o.completion_date ? parseDateSafe(o.completion_date) : undefined,
                        attachments: parsedAtts,
                        customStages: orderCustom,
                        environments,
                    };
                });

                setAllOrders(mapped);
            } catch (err) {
                console.error("Erro ao carregar dados do Portal do Cliente:", err);
                toast.error("Não foi possível conectar ao servidor no momento.");
            } finally {
                setLoadingData(false);
            }
        };

        loadPortalData();
    }, []);

    // Filtra apenas as OS que pertencem ao número de celular verificado
    const matchingOrders = useMemo(() => {
        if (!verifiedPhone) return [];
        const byPhone = allOrders.filter((o) => phonesMatch(verifiedPhone, o.clientPhone));

        // Se veio um parâmetro ?os=OS-XXX na URL e ele pertence a esse celular, prioriza ele no topo
        if (osParam) {
            const normTarget = osParam.toLowerCase().replace(/[^a-z0-9]/g, "");
            return [...byPhone].sort((a, b) => {
                const aNorm = a.ticketNumber.toLowerCase().replace(/[^a-z0-9]/g, "");
                const bNorm = b.ticketNumber.toLowerCase().replace(/[^a-z0-9]/g, "");
                if (aNorm === normTarget) return -1;
                if (bNorm === normTarget) return 1;
                return 0;
            });
        }

        return byPhone;
    }, [allOrders, verifiedPhone, osParam]);

    // Se havia um telefone na sessão mas ele não corresponde à OS do link atual, exige nova validação
    useEffect(() => {
        if (loadingData || !verifiedPhone) return;

        if (osParam) {
            const normTarget = osParam.toLowerCase().replace(/[^a-z0-9]/g, "");
            const targetOrder = allOrders.find(
                (o) =>
                    o.ticketNumber.toLowerCase().replace(/[^a-z0-9]/g, "") === normTarget ||
                    o.id.toLowerCase() === osParam.toLowerCase()
            );

            if (targetOrder && !phonesMatch(verifiedPhone, targetOrder.clientPhone)) {
                setVerifiedPhone(null);
                sessionStorage.removeItem(SESSION_VERIFIED_PHONE_KEY);
                return;
            }
        }

        if (matchingOrders.length > 0 && !selectedOrderId) {
            setSelectedOrderId(matchingOrders[0].id);
        }
    }, [loadingData, verifiedPhone, osParam, allOrders, matchingOrders, selectedOrderId]);

    const activeOrder = useMemo(() => {
        if (matchingOrders.length === 0) return null;
        return matchingOrders.find((o) => o.id === selectedOrderId) || matchingOrders[0];
    }, [matchingOrders, selectedOrderId]);

    // Formata o celular enquanto o cliente digita: (22) 99703-9852
    const handlePhoneInputChange = (raw: string) => {
        setAuthError(null);
        const digits = raw.replace(/\D/g, "").slice(0, 11);
        if (digits.length === 0) {
            setPhoneInput("");
            return;
        }
        if (digits.length <= 2) {
            setPhoneInput(`(${digits}`);
        } else if (digits.length <= 6) {
            setPhoneInput(`(${digits.slice(0, 2)}) ${digits.slice(2)}`);
        } else if (digits.length <= 10) {
            setPhoneInput(`(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`);
        } else {
            setPhoneInput(`(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`);
        }
    };

    const handleVerifyPhone = (e: React.FormEvent) => {
        e.preventDefault();
        setAuthError(null);

        const cleanDigits = normalizePhoneDigits(phoneInput);
        if (cleanDigits.length < 8) {
            setAuthError("Por favor, digite seu número de celular completo com DDD (ex: 22 99703-9852).");
            return;
        }

        const targetTicket = (osFilterInput || osParam || "").trim();

        if (targetTicket) {
            const normTarget = targetTicket.toLowerCase().replace(/[^a-z0-9]/g, "");
            const foundOS = allOrders.find(
                (o) =>
                    o.ticketNumber.toLowerCase().replace(/[^a-z0-9]/g, "") === normTarget ||
                    o.ticketNumber.toLowerCase() === targetTicket.toLowerCase()
            );

            if (!foundOS) {
                setAuthError(`Ordem de Serviço "${targetTicket}" não encontrada. Verifique o código ou consulte apenas pelo seu celular.`);
                return;
            }

            if (!phonesMatch(cleanDigits, foundOS.clientPhone)) {
                setAuthError(
                    "O número de celular informado não corresponde ao titular desta Ordem de Serviço. Por segurança, apenas o celular cadastrado no pedido pode visualizar este projeto."
                );
                return;
            }

            setVerifiedPhone(cleanDigits);
            setSelectedOrderId(foundOS.id);
            sessionStorage.setItem(SESSION_VERIFIED_PHONE_KEY, cleanDigits);
            toast.success(`Acesso confirmado! Bem-vindo(a), ${foundOS.client.split(" ")[0]}.`);
            return;
        }

        // Busca todas as OS vinculadas a este número de celular
        const matched = allOrders.filter((o) => phonesMatch(cleanDigits, o.clientPhone));
        if (matched.length === 0) {
            setAuthError(
                "Nenhuma Ordem de Serviço ativa foi encontrada para este número de celular. Verifique se digitou o mesmo número (com DDD) informado no fechamento do pedido."
            );
            return;
        }

        setVerifiedPhone(cleanDigits);
        setSelectedOrderId(matched[0].id);
        sessionStorage.setItem(SESSION_VERIFIED_PHONE_KEY, cleanDigits);
        toast.success(`Acesso confirmado! Bem-vindo(a), ${matched[0].client.split(" ")[0]}.`);
    };

    const handleLogoutPortal = () => {
        setVerifiedPhone(null);
        setSelectedOrderId(null);
        setPhoneInput("");
        setAuthError(null);
        sessionStorage.removeItem(SESSION_VERIFIED_PHONE_KEY);
    };

    // Calcula etapas e progresso da OS ativa
    const orderStages: OSStageConfig[] = useMemo(() => {
        if (!activeOrder) return DEFAULT_OS_STAGES.filter((s) => s.name !== "A Definir");
        const ordered = buildOrderedOSStages(
            activeOrder.customStages,
            activeOrder.status ? [activeOrder.status] : []
        );
        // Se a OS estiver em "A Definir", mantém na lista; caso contrário, mostra o fluxo produtivo
        if (activeOrder.status === "A Definir") return ordered;
        return ordered.filter((s) => s.name !== "A Definir");
    }, [activeOrder]);

    const currentStageIndex = useMemo(() => {
        if (!activeOrder) return 0;
        const idx = orderStages.findIndex(
            (s) => s.name.toLowerCase() === (activeOrder.status || "").toLowerCase()
        );
        return idx >= 0 ? idx : 0;
    }, [activeOrder, orderStages]);

    const progressPercent = useMemo(() => {
        if (!activeOrder) return 0;
        if (activeOrder.status === "A Definir") return 5;
        if (activeOrder.status === "Entregue e Finalizado") return 100;
        if (orderStages.length <= 1) return 50;
        return Math.round(8 + (currentStageIndex / (orderStages.length - 1)) * 88);
    }, [activeOrder, orderStages, currentStageIndex]);

    const companyName = settings?.name || "BJL Planejados";
    const companyPhone =
        settings?.phone && settings.phone !== "(11) 9999-9999"
            ? settings.phone
            : "(22) 99703-9852";
    const companyWhatsappDigits = companyPhone.replace(/\D/g, "") || "22997039852";

    const buildSupportWhatsAppUrl = (order?: PortalOrderData | null) => {
        const text = order
            ? `Olá! Sou ${order.client} e estou acompanhando minha Ordem de Serviço *${order.ticketNumber}* (${order.action}) pelo Portal do Cliente da ${companyName}. Gostaria de tirar uma dúvida!`
            : `Olá! Estou no Portal do Cliente da ${companyName} e gostaria de ajuda para consultar o andamento dos meus móveis.`;
        return `https://wa.me/55${companyWhatsappDigits}?text=${encodeURIComponent(text)}`;
    };

    return (
        <div className="min-h-screen bg-[#060609] text-white flex flex-col relative overflow-x-hidden selection:bg-primary selection:text-black">
            {/* Background Ambient Glow */}
            <div className="fixed inset-0 pointer-events-none overflow-hidden">
                <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[400px] bg-primary/10 blur-[130px] rounded-full" />
                <div className="absolute bottom-0 right-0 w-[500px] h-[350px] bg-amber-500/5 blur-[120px] rounded-full" />
            </div>

            {/* Header */}
            <header className="sticky top-0 z-40 bg-black/75 backdrop-blur-2xl border-b border-white/[0.08] px-4 sm:px-8 py-4">
                <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate("/")}
                            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 hover:text-white transition-all"
                            title="Voltar para a Página Inicial"
                        >
                            <ArrowLeft className="h-4 w-4" />
                        </button>
                        <img
                            src={settings?.logo_url || "/logo-bjl.png"}
                            alt={companyName}
                            className="h-10 w-10 object-contain rounded-xl border border-primary/30 bg-black/60 p-0.5"
                        />
                        <div>
                            <div className="flex items-center gap-2">
                                <span className="text-base sm:text-lg font-display font-black uppercase tracking-tight shimmer-gold">
                                    {companyName}
                                </span>
                                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/15 border border-primary/30 text-[9px] font-mono font-bold text-primary uppercase tracking-wider">
                                    <ShieldCheck className="h-3 w-3" />
                                    Portal do Cliente
                                </span>
                            </div>
                            <p className="text-[10px] font-mono uppercase tracking-widest text-white/45">
                                Acompanhamento de Fabricação em Tempo Real
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {verifiedPhone && activeOrder && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={handleLogoutPortal}
                                className="h-9 rounded-xl border-white/10 bg-white/5 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-500/30 text-xs font-bold gap-1.5"
                            >
                                <LogOut className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Sair</span>
                            </Button>
                        )}
                        <a
                            href={buildSupportWhatsAppUrl(activeOrder)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-900/30 transition-all"
                        >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Falar com a Marcenaria</span>
                            <span className="sm:hidden">WhatsApp</span>
                        </a>
                    </div>
                </div>
            </header>

            {/* Main Container */}
            <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 relative z-10">
                {loadingData ? (
                    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center space-y-4">
                        <div className="relative flex items-center justify-center w-20 h-20">
                            <div className="absolute inset-0 rounded-full border-2 border-dashed border-primary/40 animate-spin" />
                            <Hammer className="h-8 w-8 text-primary animate-pulse" />
                        </div>
                        <p className="text-xs font-mono uppercase tracking-[0.25em] text-white/60">
                            Sincronizando status da fábrica...
                        </p>
                    </div>
                ) : !verifiedPhone || !activeOrder ? (
                    /* TELA DE ACESSO SEGURO POR NÚMERO DE CELULAR */
                    <div className="max-w-md mx-auto my-6 sm:my-12">
                        <div className="executive-card border-metallic rounded-[2rem] p-6 sm:p-8 shadow-2xl bg-black/60 backdrop-blur-2xl border border-white/10 space-y-6 relative overflow-hidden">
                            <div className="absolute -top-24 -right-24 w-48 h-48 bg-primary/15 blur-3xl rounded-full pointer-events-none" />

                            <div className="flex flex-col items-center text-center space-y-3">
                                <div className="w-16 h-16 rounded-2xl bg-primary/15 border border-primary/35 flex items-center justify-center text-primary shadow-[0_0_25px_rgba(245,158,11,0.2)]">
                                    <Lock className="h-7 w-7" />
                                </div>
                                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-mono font-bold uppercase tracking-widest text-amber-300">
                                    <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                                    Acesso Protegido ao Cliente
                                </div>
                                <h1 className="text-2xl sm:text-3xl font-display font-black tracking-tight text-white uppercase">
                                    Acompanhe seus <span className="shimmer-gold">Móveis</span>
                                </h1>
                                <p className="text-xs text-white/60 leading-relaxed">
                                    Para sua privacidade, o status de fabricação só é liberado mediante confirmação do{" "}
                                    <strong className="text-white">número de celular</strong> cadastrado no seu pedido.
                                </p>
                            </div>

                            {osParam && (
                                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between">
                                    <div className="flex items-center gap-2.5">
                                        <Package className="h-4 w-4 text-amber-400 shrink-0" />
                                        <div>
                                            <span className="text-[9px] font-mono uppercase tracking-widest text-amber-300/80 block">
                                                Ordem de Serviço Vinculada
                                            </span>
                                            <span className="text-sm font-black text-white uppercase">
                                                #{osParam}
                                            </span>
                                        </div>
                                    </div>
                                    <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[9px] uppercase font-bold">
                                        Confirme seu Celular
                                    </Badge>
                                </div>
                            )}

                            <form onSubmit={handleVerifyPhone} className="space-y-4">
                                <div className="space-y-2">
                                    <Label htmlFor="portal-phone" className="text-[11px] font-black uppercase tracking-wider text-white/80 flex items-center gap-1.5">
                                        <Phone className="h-3.5 w-3.5 text-primary" />
                                        Seu Número de Celular (com DDD) *
                                    </Label>
                                    <Input
                                        id="portal-phone"
                                        type="tel"
                                        inputMode="numeric"
                                        autoFocus
                                        required
                                        value={phoneInput}
                                        onChange={(e) => handlePhoneInputChange(e.target.value)}
                                        placeholder="(22) 99999-9999"
                                        className="h-13 text-base font-mono font-bold bg-white/5 border-white/15 focus:border-primary rounded-2xl px-4 text-white placeholder:text-white/25"
                                    />
                                </div>

                                {!osParam && (
                                    <div className="space-y-2">
                                        <Label htmlFor="portal-os" className="text-[10px] font-bold uppercase tracking-wider text-white/50 flex items-center justify-between">
                                            <span>Número da OS (Opcional)</span>
                                            <span className="text-[9px] text-white/35">Ex: OS-045</span>
                                        </Label>
                                        <Input
                                            id="portal-os"
                                            type="text"
                                            value={osFilterInput}
                                            onChange={(e) => {
                                                setAuthError(null);
                                                setOsFilterInput(e.target.value);
                                            }}
                                            placeholder="Deixe em branco para buscar todas pelo celular"
                                            className="h-11 text-xs font-mono bg-white/[0.03] border-white/10 rounded-xl px-4 text-white placeholder:text-white/25"
                                        />
                                    </div>
                                )}

                                {authError && (
                                    <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
                                        <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                                        <div className="space-y-1">
                                            <p className="leading-relaxed font-medium">{authError}</p>
                                        </div>
                                    </div>
                                )}

                                <Button
                                    type="submit"
                                    className="w-full h-13 rounded-2xl bg-primary hover:bg-primary/90 text-black font-display font-black uppercase tracking-widest text-xs shadow-xl shadow-primary/20 flex items-center justify-center gap-2 transition-all"
                                >
                                    <Search className="h-4 w-4" />
                                    Consultar Status dos Meus Móveis
                                </Button>
                            </form>

                            <div className="pt-4 border-t border-white/10 text-center space-y-2">
                                <p className="text-[11px] text-white/40">
                                    Não conseguiu acessar ou trocou de número?
                                </p>
                                <a
                                    href={buildSupportWhatsAppUrl(null)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                                >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                    Solicitar liberação no WhatsApp da {companyName}
                                </a>
                            </div>
                        </div>
                    </div>
                ) : (
                    /* PAINEL DE ACOMPANHAMENTO DO CLIENTE VALIDADO */
                    <div className="space-y-6 animate-in fade-in duration-500">
                        {/* Barra de Boas-Vindas & Seletor de Projetos (caso o cliente tenha mais de 1 OS) */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5 rounded-3xl bg-white/[0.03] border border-white/10">
                            <div className="flex items-center gap-3">
                                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                                    <ShieldCheck className="h-5 w-5" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h2 className="text-base sm:text-lg font-display font-black uppercase text-white">
                                            Olá, {activeOrder.client}
                                        </h2>
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-mono font-bold text-emerald-300">
                                            🔒 Celular Verificado ({formatPhoneBR(verifiedPhone)})
                                        </span>
                                    </div>
                                    <p className="text-xs text-white/50">
                                        Acompanhe abaixo cada etapa da produção dos seus móveis planejados.
                                    </p>
                                </div>
                            </div>

                            {matchingOrders.length > 1 && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-mono uppercase text-white/40 mr-1">
                                        Seus Projetos:
                                    </span>
                                    {matchingOrders.map((ord) => (
                                        <button
                                            key={ord.id}
                                            type="button"
                                            onClick={() => {
                                                setSelectedOrderId(ord.id);
                                                setSearchParams({ os: ord.ticketNumber }, { replace: true });
                                            }}
                                            className={cn(
                                                "px-3 py-1.5 rounded-xl text-xs font-black uppercase transition-all border",
                                                ord.id === activeOrder.id
                                                    ? "bg-primary text-black border-primary shadow-lg shadow-primary/20"
                                                    : "bg-white/5 text-white/70 border-white/10 hover:bg-white/10"
                                            )}
                                        >
                                            {ord.ticketNumber}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Card Principal: Estado Atual dos Móveis */}
                        {(() => {
                            const stageInfo = getClientStageInfo(activeOrder.status);
                            const isFinished = activeOrder.status === "Entregue e Finalizado";
                            const isWaitingMaterial =
                                activeOrder.status.toLowerCase() === "aguardando material";

                            return (
                                <div className="executive-card border-metallic rounded-[2rem] p-6 sm:p-8 shadow-2xl bg-gradient-to-br from-white/[0.05] via-black/60 to-black/90 border border-white/15 relative overflow-hidden space-y-6">
                                    <div className="absolute -top-24 -right-24 w-64 h-64 bg-primary/15 blur-3xl rounded-full pointer-events-none" />

                                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-5">
                                        <div className="space-y-1.5">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="px-2.5 py-1 rounded-lg bg-primary/20 border border-primary/40 text-primary font-mono text-xs font-black">
                                                    #{activeOrder.ticketNumber}
                                                </span>
                                                <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white/70 font-mono text-[10px] font-bold uppercase tracking-wider">
                                                    {activeOrder.type}
                                                </span>
                                            </div>
                                            <h3 className="text-xl sm:text-2xl font-display font-black uppercase tracking-tight text-white">
                                                {activeOrder.action || "Móveis Planejados Sob Medida"}
                                            </h3>
                                        </div>

                                        <div className="flex items-center gap-4 sm:gap-6 bg-black/40 border border-white/10 px-4 py-3 rounded-2xl self-start md:self-center">
                                            <div>
                                                <span className="text-[9px] font-mono uppercase tracking-widest text-white/40 block">
                                                    Início do Pedido
                                                </span>
                                                <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 mt-0.5">
                                                    <Calendar className="h-3.5 w-3.5 text-primary" />
                                                    {activeOrder.openDate.toLocaleDateString("pt-BR")}
                                                </span>
                                            </div>
                                            <div className="h-8 w-px bg-white/10" />
                                            <div>
                                                <span className="text-[9px] font-mono uppercase tracking-widest text-white/40 block">
                                                    {isFinished ? "Concluído em" : "Previsão Estimada"}
                                                </span>
                                                <span className="text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1.5 mt-0.5">
                                                    <Clock className="h-3.5 w-3.5 text-amber-400" />
                                                    {(isFinished && activeOrder.completionDate
                                                        ? activeOrder.completionDate
                                                        : activeOrder.forecastDate
                                                    ).toLocaleDateString("pt-BR")}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Destaque da Etapa Atual */}
                                    <div
                                        className={cn(
                                            "p-5 sm:p-6 rounded-3xl border relative overflow-hidden transition-all",
                                            isFinished
                                                ? "bg-emerald-500/15 border-emerald-500/40"
                                                : isWaitingMaterial
                                                ? "bg-rose-500/10 border-rose-500/35"
                                                : "bg-primary/10 border-primary/35"
                                        )}
                                    >
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                            <div className="space-y-2 max-w-2xl">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="relative flex h-2.5 w-2.5">
                                                        <span
                                                            className={cn(
                                                                "animate-ping absolute inline-flex h-full w-full rounded-full opacity-75",
                                                                isFinished
                                                                    ? "bg-emerald-400"
                                                                    : isWaitingMaterial
                                                                    ? "bg-rose-400"
                                                                    : "bg-primary"
                                                            )}
                                                        />
                                                        <span
                                                            className={cn(
                                                                "relative inline-flex rounded-full h-2.5 w-2.5",
                                                                isFinished
                                                                    ? "bg-emerald-500"
                                                                    : isWaitingMaterial
                                                                    ? "bg-rose-500"
                                                                    : "bg-primary"
                                                            )}
                                                        />
                                                    </span>
                                                    <span className="text-[10px] font-mono font-black uppercase tracking-[0.2em] text-amber-300">
                                                        STATUS ATUAL DOS SEUS MÓVEIS • {stageInfo.badge}
                                                    </span>
                                                </div>

                                                <h4 className="text-xl sm:text-2xl font-display font-black uppercase text-white tracking-tight">
                                                    {activeOrder.status}
                                                </h4>
                                                <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
                                                    {stageInfo.description}
                                                </p>
                                            </div>

                                            <div className="flex sm:flex-col items-center sm:items-end justify-between bg-black/40 border border-white/10 px-4 py-3 rounded-2xl shrink-0">
                                                <span className="text-[10px] font-mono uppercase tracking-wider text-white/50">
                                                    Avanço Geral
                                                </span>
                                                <span className="text-2xl sm:text-3xl font-mono font-black text-primary">
                                                    {progressPercent}%
                                                </span>
                                            </div>
                                        </div>

                                        {/* Barra de Progresso */}
                                        <div className="mt-5 space-y-2">
                                            <div className="w-full h-3 bg-black/50 rounded-full overflow-hidden p-0.5 border border-white/10">
                                                <div
                                                    className={cn(
                                                        "h-full rounded-full transition-all duration-1000",
                                                        isFinished
                                                            ? "bg-gradient-to-r from-emerald-500 to-emerald-300"
                                                            : "bg-gradient-to-r from-amber-600 via-primary to-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.5)]"
                                                    )}
                                                    style={{ width: `${progressPercent}%` }}
                                                />
                                            </div>
                                            <div className="flex justify-between text-[10px] font-mono uppercase text-white/45">
                                                <span>Início do Projeto</span>
                                                <span>
                                                    Etapa {currentStageIndex + 1} de {orderStages.length}
                                                </span>
                                                <span>Entrega & Instalação</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Progresso por Ambiente (se houver tarefas cadastradas com ambiente) */}
                        {activeOrder.environments.length > 0 && (
                            <div className="executive-card border-metallic rounded-[2rem] p-6 sm:p-7 bg-black/50 border border-white/10 space-y-4">
                                <div className="flex items-center gap-2.5">
                                    <div className="p-2 rounded-xl bg-primary/15 border border-primary/30 text-primary">
                                        <Layers className="h-4 w-4" />
                                    </div>
                                    <div>
                                        <h3 className="text-sm sm:text-base font-display font-black uppercase text-white">
                                            Andamento por Ambiente
                                        </h3>
                                        <p className="text-[11px] text-white/50">
                                            Evolução individual dos cômodos do seu projeto
                                        </p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {activeOrder.environments.map((env) => (
                                        <div
                                            key={env.name}
                                            className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2"
                                        >
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-black uppercase text-white">
                                                    {env.name}
                                                </span>
                                                <Badge
                                                    className={cn(
                                                        "text-[10px] font-mono font-bold",
                                                        env.isDone
                                                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                                            : "bg-primary/20 text-primary border-primary/30"
                                                    )}
                                                >
                                                    {env.percentage}%
                                                </Badge>
                                            </div>
                                            <div className="w-full h-2 bg-black/50 rounded-full overflow-hidden">
                                                <div
                                                    className={cn(
                                                        "h-full rounded-full transition-all duration-700",
                                                        env.isDone ? "bg-emerald-500" : "bg-primary"
                                                    )}
                                                    style={{ width: `${env.percentage}%` }}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Fotos da Produção (Apenas as liberadas pela marcenaria) */}
                        {activeOrder.attachments.length > 0 && (
                            <div className="executive-card border-metallic rounded-[2rem] p-6 sm:p-7 bg-black/50 border border-white/10 space-y-4">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                        <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
                                            <Camera className="h-4 w-4" />
                                        </div>
                                        <div>
                                            <h3 className="text-sm sm:text-base font-display font-black uppercase text-white">
                                                Registros Visuais do Seu Projeto
                                            </h3>
                                            <p className="text-[11px] text-white/50">
                                                Fotos e imagens compartilhadas pela equipe da {companyName}
                                            </p>
                                        </div>
                                    </div>
                                    <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                        {activeOrder.attachments.length}{" "}
                                        {activeOrder.attachments.length === 1 ? "foto" : "fotos"}
                                    </Badge>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                                    {activeOrder.attachments.map((att, i) => (
                                        <div
                                            key={att.id || i}
                                            onClick={() => setLightboxPhoto(att)}
                                            className="group cursor-pointer rounded-2xl overflow-hidden bg-white/[0.03] border border-white/10 hover:border-primary/50 transition-all flex flex-col"
                                        >
                                            <div className="relative aspect-video bg-black overflow-hidden">
                                                <img
                                                    src={att.url}
                                                    alt={att.title || "Foto do Projeto"}
                                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                                    loading="lazy"
                                                />
                                                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                                                <div className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/70 text-white border border-white/15 flex items-center gap-1 text-[10px] font-bold">
                                                    <Eye className="h-3 w-3 text-primary" />
                                                    Ampliar
                                                </div>
                                            </div>
                                            <div className="p-3">
                                                <p className="text-xs font-bold text-white truncate">
                                                    {att.title || "Registro do Projeto"}
                                                </p>
                                                {att.createdAt && (
                                                    <p className="text-[10px] text-white/40 mt-0.5">
                                                        {new Date(att.createdAt).toLocaleDateString("pt-BR")}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Linha do Tempo Completa Passo a Passo */}
                        <div className="executive-card border-metallic rounded-[2rem] p-6 sm:p-8 bg-black/50 border border-white/10 space-y-6">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                                <div className="flex items-center gap-2.5">
                                    <div className="p-2.5 rounded-xl bg-primary/15 border border-primary/30 text-primary">
                                        <Sparkles className="h-4 w-4" />
                                    </div>
                                    <div>
                                        <h3 className="text-base sm:text-lg font-display font-black uppercase text-white">
                                            Linha do Tempo da Fabricação
                                        </h3>
                                        <p className="text-xs text-white/50">
                                            Acompanhe todas as fases pelas quais o seu móvel passa em nossa oficina
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="relative pl-4 sm:pl-6 space-y-3 before:absolute before:top-3 before:bottom-3 before:left-[23px] sm:before:left-[31px] before:w-0.5 before:bg-white/10">
                                {orderStages.map((stage, idx) => {
                                    const isFinishedOrder =
                                        activeOrder.status === "Entregue e Finalizado";
                                    const isCompleted = isFinishedOrder || idx < currentStageIndex;
                                    const isCurrent = !isFinishedOrder && idx === currentStageIndex;
                                    const info = getClientStageInfo(stage.name);

                                    return (
                                        <div
                                            key={stage.name}
                                            className={cn(
                                                "relative flex items-start gap-4 p-4 rounded-2xl border transition-all",
                                                isCurrent
                                                    ? "bg-primary/15 border-primary/50 shadow-[0_0_25px_rgba(245,158,11,0.15)]"
                                                    : isCompleted
                                                    ? "bg-emerald-500/[0.06] border-emerald-500/25"
                                                    : "bg-white/[0.015] border-white/[0.06] opacity-60"
                                            )}
                                        >
                                            {/* Ícone da Etapa */}
                                            <div
                                                className={cn(
                                                    "w-8 h-8 rounded-xl flex items-center justify-center shrink-0 relative z-10 font-mono text-xs font-black border",
                                                    isCurrent
                                                        ? "bg-primary text-black border-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.6)] animate-pulse"
                                                        : isCompleted
                                                        ? "bg-emerald-500 text-black border-emerald-400"
                                                        : "bg-slate-900 text-white/40 border-white/15"
                                                )}
                                            >
                                                {isCompleted ? (
                                                    <CheckCircle2 className="h-4 w-4 stroke-[2.5]" />
                                                ) : (
                                                    idx + 1
                                                )}
                                            </div>

                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <h4
                                                            className={cn(
                                                                "text-xs sm:text-sm font-display font-black uppercase tracking-tight",
                                                                isCurrent
                                                                    ? "text-primary"
                                                                    : isCompleted
                                                                    ? "text-white"
                                                                    : "text-white/60"
                                                            )}
                                                        >
                                                            {stage.name}
                                                        </h4>
                                                        {!stage.isDefault && (
                                                            <span className="text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full bg-primary/20 text-primary border border-primary/30">
                                                                Etapa Personalizada
                                                            </span>
                                                        )}
                                                    </div>

                                                    {isCurrent ? (
                                                        <span className="px-2.5 py-0.5 rounded-full bg-primary text-black font-mono text-[9px] font-black uppercase tracking-wider">
                                                            🔨 Etapa Atual
                                                        </span>
                                                    ) : isCompleted ? (
                                                        <span className="text-[10px] font-mono font-bold text-emerald-400 flex items-center gap-1">
                                                            Concluída
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] font-mono text-white/35">
                                                            Aguardando
                                                        </span>
                                                    )}
                                                </div>

                                                {(isCurrent || isCompleted) && (
                                                    <p className="text-xs text-white/65 mt-1 leading-relaxed">
                                                        {info.description}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Rodapé de Suporte ao Cliente */}
                        <div className="p-6 rounded-3xl bg-gradient-to-r from-primary/15 via-black/60 to-emerald-500/10 border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
                            <div className="space-y-1 text-center sm:text-left">
                                <h4 className="text-sm font-display font-black uppercase text-white">
                                    Dúvidas sobre o seu projeto ou entrega?
                                </h4>
                                <p className="text-xs text-white/60">
                                    Nossa equipe está pronta para atender você diretamente pelo WhatsApp.
                                </p>
                            </div>
                            <a
                                href={buildSupportWhatsAppUrl(activeOrder)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-black uppercase tracking-wider text-xs shadow-xl shadow-emerald-900/30 shrink-0 transition-all"
                            >
                                <MessageCircle className="h-4 w-4" />
                                Falar sobre a {activeOrder.ticketNumber}
                                <ChevronRight className="h-4 w-4" />
                            </a>
                        </div>
                    </div>
                )}
            </main>

            {/* Lightbox de Foto para o Cliente */}
            {lightboxPhoto && (
                <Dialog open={!!lightboxPhoto} onOpenChange={() => setLightboxPhoto(null)}>
                    <DialogContent className="max-w-4xl bg-black/95 border-white/15 text-white p-2 sm:p-4 rounded-3xl overflow-hidden">
                        <div className="relative flex items-center justify-center max-h-[75vh] bg-black rounded-2xl overflow-hidden">
                            <img
                                src={lightboxPhoto.url}
                                alt={lightboxPhoto.title || "Foto do Projeto"}
                                className="max-w-full max-h-[75vh] object-contain"
                            />
                            <button
                                type="button"
                                onClick={() => setLightboxPhoto(null)}
                                className="absolute top-3 right-3 p-2 rounded-full bg-black/70 hover:bg-black text-white border border-white/20"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        <div className="p-2 flex items-center justify-between">
                            <span className="text-sm font-bold text-white">
                                {lightboxPhoto.title || "Registro do Projeto"}
                            </span>
                            {lightboxPhoto.createdAt && (
                                <span className="text-xs text-white/50">
                                    {new Date(lightboxPhoto.createdAt).toLocaleDateString("pt-BR")}
                                </span>
                            )}
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
};

export default PortalCliente;
