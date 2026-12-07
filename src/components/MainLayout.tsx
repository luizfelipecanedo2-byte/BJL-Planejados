
import {
    DollarSign,
    TrendingUp,
    ClipboardList,
    Package,
    Calendar,
    CalendarDays,
    Menu,
    X,
    Users,
    LogOut,
    UserCircle,
    Calculator,
    Armchair,
    Sofa,
    Ruler,
    CheckSquare,
    Settings,
    ChevronLeft,
    ChevronRight,
    Palette,
    Volume2,
    VolumeX,
    AlertTriangle,
    Clock,
    ShieldCheck,
    Zap,
    Sparkles,
    Plus,
    RotateCw,
    ChevronUp,
    ChevronDown
} from "lucide-react";


import { useState, useEffect, useRef } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { motion, AnimatePresence, useMotionValue, useSpring } from "framer-motion";

import { CommandMenu } from "./CommandMenu";
import { Search } from "lucide-react";
import { NotificationBell } from "./notifications/NotificationBell";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { checkAndNotifyOverdueTasks } from "@/lib/notifications";
import { checkAndAutoLaunchCommission } from "@/services/commissionService";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { Magnetic } from "./ui/Magnetic";
import { playClickSound, playHoverSound, playTransitionSound } from "@/lib/audio";
import { PWAInstallButton } from "./shared/PWAInstallButton";
import { BJLPartnerChat } from "./ai/BJLPartnerChat";
import { QuickLaunchAIDialog } from "./financeiro/QuickLaunchAIDialog";
import {
    AnimatedCabinet3D,
    AnimatedTapeMeasure,
    ToolRackWidget,
    FloatingSawdustBackground,
} from "./ui/WoodworkingArt";


const MainLayout = () => {
    const { settings } = useCompanySettings();
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
        return localStorage.getItem("isSidebarCollapsed") === "true";
    });

    const [currentTheme, setCurrentTheme] = useState<string>(() => {
        return localStorage.getItem("appTheme") || "theme-gold";
    });
    const [isThemePanelOpen, setIsThemePanelOpen] = useState(false);
    const [soundsEnabled, setSoundsEnabled] = useState(() => {
        return localStorage.getItem("ui_sounds") !== "false";
    });

    const [isQuickSheetOpen, setIsQuickSheetOpen] = useState(false);

    const [rotationMode, setRotationMode] = useState<"normal" | "cw" | "ccw">(() => {
        // Nunca inicia girado em celulares (< 768px) para evitar tela presa na horizontal
        if (typeof window !== "undefined" && window.innerWidth < 768) {
            localStorage.removeItem("bjl_page_rotation_mode");
            return "normal";
        }
        const saved = localStorage.getItem("bjl_page_rotation_mode");
        if (saved === "cw" || saved === "ccw") return saved;
        return "normal";
    });

    const isHorizontalForced = rotationMode !== "normal";
    const mainScrollRef = useRef<HTMLElement | null>(null);
    const [rotatedViewport, setRotatedViewport] = useState<{
        width: number;
        height: number;
    }>(() => ({
        width: typeof window !== "undefined" ? window.innerHeight : 1280,
        height: typeof window !== "undefined" ? window.innerWidth : 800,
    }));

    // Sincroniza as medidas reais em pixels da tela visível do Tablet (evita que min-height: 100% ou 100vh corte o final da página!)
    useEffect(() => {
        const updateViewportVars = () => {
            const physW = Math.round(
                window.visualViewport?.width ||
                    document.documentElement.clientWidth ||
                    window.innerWidth
            );
            const physH = Math.round(
                window.visualViewport?.height ||
                    document.documentElement.clientHeight ||
                    window.innerHeight
            );
            const root = document.documentElement;
            root.style.setProperty("--bjl-phys-w", `${physW}px`);
            root.style.setProperty("--bjl-phys-h", `${physH}px`);
            root.style.setProperty("--bjl-rot-w", `${physH}px`);
            root.style.setProperty("--bjl-rot-h", `${physW}px`);
            setRotatedViewport({ width: physH, height: physW });
        };

        updateViewportVars();
        window.addEventListener("resize", updateViewportVars);
        window.addEventListener("orientationchange", updateViewportVars);
        window.visualViewport?.addEventListener("resize", updateViewportVars);

        return () => {
            window.removeEventListener("resize", updateViewportVars);
            window.removeEventListener("orientationchange", updateViewportVars);
            window.visualViewport?.removeEventListener(
                "resize",
                updateViewportVars
            );
        };
    }, [rotationMode]);

    // Ponte de Rolagem (Touch no Tablet + Trackpad do Teclado) quando a página está girada em 90°
    useEffect(() => {
        if (rotationMode === "normal") return;

        const findScrollableChain = (
            startEl: HTMLElement | null
        ): HTMLElement[] => {
            const chain: HTMLElement[] = [];
            let el: HTMLElement | null = startEl;
            while (
                el &&
                el !== document.body &&
                el !== document.documentElement
            ) {
                const style = window.getComputedStyle(el);
                const canScrollY =
                    (style.overflowY === "auto" ||
                        style.overflowY === "scroll") &&
                    el.scrollHeight > el.clientHeight + 2;
                if (canScrollY) {
                    chain.push(el);
                }
                el = el.parentElement;
            }
            if (
                mainScrollRef.current &&
                !chain.includes(mainScrollRef.current)
            ) {
                chain.push(mainScrollRef.current);
            }
            return chain;
        };

        // Aplica a rolagem vertical; se um card interno chegar no limite, transfere o restante da rolagem para o <main> até o final da página!
        const applyScrollYWithChain = (
            chain: HTMLElement[],
            deltaY: number
        ) => {
            if (!deltaY || chain.length === 0) return;
            for (const el of chain) {
                const prevTop = el.scrollTop;
                const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
                const canMoveDown = deltaY > 0 && prevTop < maxTop - 0.5;
                const canMoveUp = deltaY < 0 && prevTop > 0.5;

                if (canMoveDown || canMoveUp || el === chain[chain.length - 1]) {
                    el.scrollTop = Math.max(
                        0,
                        Math.min(maxTop, prevTop + deltaY)
                    );
                    if (Math.abs(el.scrollTop - prevTop) > 0.5) {
                        return;
                    }
                }
            }
        };

        let activeChain: HTMLElement[] = [];
        let lastX = 0;
        let lastY = 0;
        let velocityY = 0;
        let momentumFrame: number | null = null;

        const stopMomentum = () => {
            if (momentumFrame !== null) {
                cancelAnimationFrame(momentumFrame);
                momentumFrame = null;
            }
        };

        const onTouchStart = (e: TouchEvent) => {
            stopMomentum();
            if (e.touches.length !== 1) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest("[data-lock-touch='true']")) {
                activeChain = [];
                return;
            }
            activeChain = findScrollableChain(target);
            lastX = e.touches[0].clientX;
            lastY = e.touches[0].clientY;
            velocityY = 0;
        };

        const onTouchMove = (e: TouchEvent) => {
            if (activeChain.length === 0 || e.touches.length !== 1) return;
            const curX = e.touches[0].clientX;
            const curY = e.touches[0].clientY;
            const dx = curX - lastX;
            const dy = curY - lastY;
            lastX = curX;
            lastY = curY;

            // Sempre bloqueia o touchcancel nativo do navegador para a rolagem nunca travar no meio do caminho
            if (e.cancelable) {
                e.preventDefault();
            }

            // Quando a tela está girada em 90°, o arrasto vertical (para cima e para baixo) corre no eixo X físico do tablet
            const deltaScrollY = rotationMode === "cw" ? dx : -dx;
            const deltaScrollX = rotationMode === "cw" ? dy : -dy;

            if (Math.abs(deltaScrollY) >= Math.abs(deltaScrollX) * 0.4) {
                const stepY = deltaScrollY * 1.45;
                applyScrollYWithChain(activeChain, stepY);
                velocityY = stepY;
            } else {
                const targetEl = activeChain[0];
                if (targetEl) {
                    targetEl.scrollLeft += deltaScrollX * 1.25;
                }
            }
        };

        const onTouchEnd = () => {
            if (activeChain.length === 0 || Math.abs(velocityY) < 1.2) {
                activeChain = [];
                return;
            }
            const chainCopy = [...activeChain];
            const step = () => {
                velocityY *= 0.93;
                if (Math.abs(velocityY) < 0.4) {
                    momentumFrame = null;
                    return;
                }
                applyScrollYWithChain(chainCopy, velocityY);
                momentumFrame = requestAnimationFrame(step);
            };
            momentumFrame = requestAnimationFrame(step);
        };

        const onWheel = (e: WheelEvent) => {
            const target = e.target as HTMLElement | null;
            const chain = findScrollableChain(target);
            if (chain.length === 0) return;
            const delta =
                Math.abs(e.deltaY) >= Math.abs(e.deltaX)
                    ? e.deltaY
                    : e.deltaX;
            if (delta !== 0) {
                applyScrollYWithChain(chain, delta);
                if (e.cancelable) e.preventDefault();
            }
        };

        window.addEventListener("touchstart", onTouchStart, { passive: true });
        window.addEventListener("touchmove", onTouchMove, { passive: false });
        window.addEventListener("touchend", onTouchEnd, { passive: true });
        window.addEventListener("wheel", onWheel, { passive: false });

        return () => {
            stopMomentum();
            window.removeEventListener("touchstart", onTouchStart);
            window.removeEventListener("touchmove", onTouchMove);
            window.removeEventListener("touchend", onTouchEnd);
            window.removeEventListener("wheel", onWheel);
        };
    }, [rotationMode]);

    const applyPageRotation = (mode: "normal" | "cw" | "ccw") => {
        setRotationMode(mode);
        localStorage.setItem("bjl_page_rotation_mode", mode);
        const root = document.documentElement;
        root.classList.remove("bjl-rot-cw", "bjl-rot-ccw", "bjl-force-horizontal", "bjl-force-vertical");
        if (mode === "cw") {
            root.classList.add("bjl-rot-cw", "bjl-force-horizontal");
        } else if (mode === "ccw") {
            root.classList.add("bjl-rot-ccw", "bjl-force-horizontal");
        }
        window.dispatchEvent(
            new CustomEvent("bjl-orientation-change", {
                detail: { horizontal: mode !== "normal", mode },
            })
        );
    };

    useEffect(() => {
        // Aplica a rotação salva assim que o sistema abre (em todas as abas: Financeiro, Medição, etc.)
        const root = document.documentElement;
        root.classList.remove("bjl-rot-cw", "bjl-rot-ccw", "bjl-force-horizontal", "bjl-force-vertical");
        if (rotationMode === "cw") {
            root.classList.add("bjl-rot-cw", "bjl-force-horizontal");
        } else if (rotationMode === "ccw") {
            root.classList.add("bjl-rot-ccw", "bjl-force-horizontal");
        }
    }, [rotationMode]);

    const toggleScreenOrientation = () => {
        if (rotationMode === "normal") {
            applyPageRotation("cw");
            toast.success("Página inteira girada para Horizontal (Teclado)! Se ficar de cabeça para baixo, clique em 'Inverter'.");
        } else {
            applyPageRotation("normal");
            toast.info("Página voltou para a posição Vertical normal.");
        }
    };

    const flipHorizontalSide = () => {
        const next = rotationMode === "cw" ? "ccw" : "cw";
        applyPageRotation(next);
        toast.success("Lado da tela horizontal invertido (180°)!");
    };

    useEffect(() => {
        const onOrientationEvt = (e: Event) => {
            const detail = (e as CustomEvent)?.detail;
            if (detail?.mode && (detail.mode === "normal" || detail.mode === "cw" || detail.mode === "ccw")) {
                setRotationMode(detail.mode);
            } else if (detail && typeof detail.horizontal === "boolean") {
                setRotationMode(detail.horizontal ? "cw" : "normal");
            }
        };
        window.addEventListener("bjl-orientation-change", onOrientationEvt);
        return () =>
            window.removeEventListener("bjl-orientation-change", onOrientationEvt);
    }, []);

    const toggleSounds = () => {
        const newValue = !soundsEnabled;
        setSoundsEnabled(newValue);
        localStorage.setItem("ui_sounds", newValue ? "true" : "false");
        if (newValue) {
            setTimeout(() => {
                playClickSound();
            }, 50);
            toast.success("Efeitos sonoros ativados!");
        } else {
            toast.success("Efeitos sonoros desativados.");
        }
    };


    useEffect(() => {
        const themes = ["theme-gold", "theme-emerald", "theme-sapphire", "theme-amethyst"];
        themes.forEach(t => document.documentElement.classList.remove(t));
        document.documentElement.classList.add(currentTheme);
        
        // Mantém a classe 'dark' ativa em todos os temas para garantir contraste perfeito de textos e cards
        document.documentElement.classList.add("dark");
        
        localStorage.setItem("appTheme", currentTheme);
    }, [currentTheme]);

    const [overdueCount, setOverdueCount] = useState<number>(0);
    const [overdueSum, setOverdueSum] = useState<number>(0);
    const [todayDueCount, setTodayDueCount] = useState<number>(0);
    const [todayDueSum, setTodayDueSum] = useState<number>(0);

    const [role, setRole] = useState<string | null>('colaborador');
    const [userEmail, setUserEmail] = useState<string | null>(null);
    const location = useLocation();
    const navigate = useNavigate();

    const toggleSidebarCollapse = () => {
        setIsSidebarCollapsed(prev => {
            const next = !prev;
            localStorage.setItem("isSidebarCollapsed", String(next));
            return next;
        });
    };

    const fetchFinancialAlerts = async () => {
        try {
            // Apenas administradores devem ver alertas de contas a pagar
            if (role !== 'admin') {
                setOverdueCount(0);
                setOverdueSum(0);
                setTodayDueCount(0);
                setTodayDueSum(0);
                return;
            }

            const todayStr = new Date().toISOString().split('T')[0];
            
            // 1. Contas VENCIDAS (due_date < hoje)
            const { data: overdueData, error: overdueErr } = await supabase
                .from('transactions')
                .select('amount, type')
                .eq('status', 'pending')
                .lt('due_date', todayStr);

            if (!overdueErr && overdueData) {
                const unpaidOverdueExpenses = overdueData.filter(t => t.type === 'expense');
                setOverdueCount(unpaidOverdueExpenses.length);
                setOverdueSum(unpaidOverdueExpenses.reduce((acc, t) => acc + Number(t.amount), 0));
            }

            // 2. Contas que VENCEM HOJE (due_date = hoje)
            const { data: todayData, error: todayErr } = await supabase
                .from('transactions')
                .select('amount, type')
                .eq('status', 'pending')
                .eq('due_date', todayStr);

            if (!todayErr && todayData) {
                const unpaidTodayExpenses = todayData.filter(t => t.type === 'expense');
                setTodayDueCount(unpaidTodayExpenses.length);
                setTodayDueSum(unpaidTodayExpenses.reduce((acc, t) => acc + Number(t.amount), 0));
            }
        } catch (err) {
            console.error("Erro ao buscar alertas financeiros:", err);
        }
    };

    useEffect(() => {
        const fetchUserProfile = async () => {
            const isMock = localStorage.getItem("mock_admin_session") === "true";
            if (isMock) {
                setUserEmail("luizfelipe.canedo2@gmail.com");
                setRole('admin');
                return;
            }
            try {
                const { data: { user } } = await supabase.auth.getUser();
                if (user) {
                    setUserEmail(user.email || null);
                    if (user.email === 'luizfelipe@bjl.com' || user.email === 'luizfelipe.canedo2@gmail.com') {
                        setRole('admin');
                    } else {
                        const { data: profile } = await supabase
                            .from('profiles')
                            .select('role')
                            .eq('id', user.id)
                            .single();

                        if (profile) setRole(profile.role);
                    }
                }
            } catch (e) {
                console.error("Erro ao carregar perfil:", e);
                setRole('colaborador');
            }
        };
        fetchUserProfile();
        const bgTimer = setTimeout(() => {
            checkAndNotifyOverdueTasks();
            checkAndAutoLaunchCommission();
        }, 3500);
        return () => clearTimeout(bgTimer);
    }, []);

    useEffect(() => {
        if (role === 'admin') {
            fetchFinancialAlerts();
        }
    }, [role]);

    const handleLogout = async () => {
        localStorage.removeItem("mock_admin_session");
        await supabase.auth.signOut();
        navigate("/login");
        toast.success("Logoff realizado com sucesso");
    };

    const allMenuItems = [
        { icon: TrendingUp, label: "CRM Comercial", path: "/admin", roles: ['admin'], emoji: "📊", group: "COMERCIAL & IA" },
        { icon: Ruler, label: "Medição Tablet IA", path: "/admin/medicao", roles: ['admin', 'colaborador'], emoji: "📐", group: "COMERCIAL & IA" },
        { icon: Calculator, label: "Orçamentos IA", path: "/admin/orcamento", roles: ['admin'], emoji: "💰", group: "COMERCIAL & IA" },
        { icon: Users, label: "Clientes & Equipe", path: "/admin/clientes", roles: ['admin'], emoji: "👥", group: "COMERCIAL & IA" },
        { icon: ClipboardList, label: "Ordens de Serviço", path: "/admin/ordem-servico", roles: ['admin', 'colaborador'], emoji: "📋", group: "OPERAÇÃO FABRIL" },
        { icon: CheckSquare, label: "Tarefas & Fábrica", path: "/admin/tarefas", roles: ['admin', 'colaborador'], emoji: "✅", group: "OPERAÇÃO FABRIL" },
        { icon: Package, label: "Estoque & Chapas", path: "/admin/estoque", roles: ['admin', 'colaborador'], emoji: "📦", group: "OPERAÇÃO FABRIL" },
        { icon: Calendar, label: "Pedidos da Semana", path: "/admin/pedidos-semana", roles: ['admin', 'colaborador'], emoji: "🗓️", group: "OPERAÇÃO FABRIL" },
        { icon: DollarSign, label: "Financeiro & DRE", path: "/admin/financeiro", roles: ['admin'], emoji: "🏦", group: "CORPORATIVO & ERP", badgeCount: overdueCount + todayDueCount },
        { icon: CalendarDays, label: "Agenda Executiva", path: "/admin/agenda", roles: ['admin'], emoji: "📅", group: "CORPORATIVO & ERP" },
        { icon: Settings, label: "Configurações", path: "/admin/configuracoes", roles: ['admin', 'colaborador'], emoji: "⚙️", group: "CORPORATIVO & ERP" },
    ];


    const menuItems = allMenuItems.filter(item => {
        if (role === 'admin') return true;
        return item.roles.includes('colaborador');
    });

    const groupedMenuItems = menuItems.reduce<Record<string, typeof menuItems>>((acc, item) => {
        const grp = item.group || "GERAL";
        if (!acc[grp]) acc[grp] = [];
        acc[grp].push(item);
        return acc;
    }, {});

    const currentSectionName = allMenuItems.find(item => item.path === location.pathname)?.label || "Visão Geral";

    return (
        <div
            style={
                isHorizontalForced
                    ? {
                          width: `${rotatedViewport.width}px`,
                          height: `${rotatedViewport.height}px`,
                          maxHeight: `${rotatedViewport.height}px`,
                          minHeight: 0,
                      }
                    : undefined
            }
            className={cn(
                "bg-background flex overflow-hidden w-full relative",
                isHorizontalForced
                    ? "flex-row"
                    : "h-[100dvh] h-dvh flex-col lg:flex-row"
            )}
        >
            <CommandMenu />
            <div className="aurora-bg" />
            <div className="hidden md:block">
                <FloatingSawdustBackground />
            </div>

            <aside
                style={
                    isHorizontalForced
                        ? {
                              maxHeight: `${Math.max(240, rotatedViewport.height - 24)}px`,
                          }
                        : undefined
                }
                className={cn(
                    "z-50 executive-card border-metallic shadow-2xl flex-col transition-all duration-500 rounded-3xl overflow-hidden",
                    isHorizontalForced
                        ? "flex static my-3 ml-3 mr-0"
                        : "hidden lg:flex fixed lg:static top-6 bottom-6 left-6 m-4 lg:mr-0 lg:my-6",
                    isSidebarCollapsed ? "w-20" : "w-64 lg:w-72"
                )}
            >
                <div className={cn("h-24 flex items-center justify-between shrink-0 relative overflow-hidden group border-b border-white/[0.06]", isSidebarCollapsed ? "px-2" : "px-5")}>
                    <div className={cn("flex items-center gap-3.5 w-full relative z-10 transition-all duration-500", isSidebarCollapsed ? "flex-col gap-1 justify-center" : "flex-row justify-start")}>
                        <div className="relative shrink-0">
                            <div className="absolute inset-0 bg-primary/25 blur-xl rounded-full animate-pulse" />
                            <img src={settings?.logo_url || "/logo-bjl.png"} alt={settings?.name || "BJL Planejados"} className={cn("object-contain rounded-2xl border border-primary/30 shadow-[0_0_25px_rgba(var(--primary),0.2)] bg-black/60 relative z-10 transition-all duration-500", isSidebarCollapsed ? "h-10 w-10 p-0.5" : "h-12 w-12 p-1")} />
                        </div>
                        {!isSidebarCollapsed && (
                            <div className="flex flex-col min-w-0 animate-in fade-in duration-300">
                                <div className="flex items-center gap-2">
                                    <span className="text-xl font-display font-black tracking-tight shimmer-gold uppercase truncate">
                                        {settings?.name?.split(' ')[0] || "BJL"}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded-md bg-primary/15 border border-primary/30 text-[8px] font-mono font-bold text-primary uppercase tracking-wider">
                                        OS 2.6
                                    </span>
                                </div>
                                <span className="text-[9px] font-mono uppercase tracking-[0.22em] font-semibold text-muted-foreground truncate">
                                    {settings?.name?.split(' ').slice(1).join(' ') || "Planejados"} • Enterprise
                                </span>
                            </div>
                        )}
                    </div>
                    
                    <Button 
                        variant="ghost" 
                        size="icon" 
                        onClick={() => {
                            playClickSound();
                            toggleSidebarCollapse();
                        }}
                        onMouseEnter={playHoverSound}
                        className={cn(
                            "h-7 w-7 text-muted-foreground hover:text-primary rounded-xl absolute z-20 transition-all bg-white/5 hover:bg-white/10 border border-white/10",
                            isSidebarCollapsed ? "left-1/2 -translate-x-1/2 bottom-1.5 h-6 w-6" : "right-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100"
                        )}
                        title={isSidebarCollapsed ? "Expandir Menu" : "Recolher Menu"}
                    >
                        {isSidebarCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
                    </Button>
                </div>

                {/* Floating glass profile widget with gradient border spin */}
                <div className={cn(
                    "mx-3 my-3 p-3 rounded-2xl bg-white/[0.025] border border-white/[0.07] hover:border-primary/25 transition-all duration-500 flex items-center gap-3 relative group overflow-hidden shrink-0",
                    isSidebarCollapsed ? "justify-center p-2 mx-2" : ""
                )}>
                    <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                    
                    <div className="relative shrink-0">
                        <div className="absolute -inset-1 rounded-full bg-gradient-to-tr from-primary to-transparent opacity-50 blur-[2px] group-hover:opacity-100 group-hover:animate-[spin_4s_linear_infinite] transition-opacity" />
                        <div className="w-9 h-9 rounded-full border border-black/40 p-0.5 overflow-hidden shadow-xl relative z-10 bg-background/80">
                            {role === 'admin' ? (
                                <img src="/luiz-felipe.png" className="w-full h-full object-cover rounded-full transition-transform duration-500 group-hover:scale-110" alt="Luiz Felipe" />
                            ) : (
                                <div className="w-full h-full rounded-full bg-primary/10 flex items-center justify-center">
                                    <UserCircle className="w-5 h-5 text-primary" />
                                </div>
                            )}
                        </div>
                    </div>

                    {!isSidebarCollapsed && (
                        <div className="flex flex-col min-w-0 z-10 animate-in fade-in duration-300">
                            <span className="text-xs font-display font-bold truncate tracking-tight text-foreground group-hover:text-primary transition-colors duration-300">
                                {role === 'admin' ? 'Luiz Felipe Canedo' : userEmail?.split('@')[0]}
                            </span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="relative flex h-1.5 w-1.5">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                                </span>
                                <span className="text-[9px] font-mono uppercase font-bold text-primary/80 tracking-wider leading-none truncate">
                                    {role === 'admin' ? 'CEO • Executive Mode' : 'Operador Fabril'}
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                <nav className={cn("flex-1 overflow-y-auto min-h-0 bg-transparent hide-scrollbar space-y-4", isSidebarCollapsed ? "p-2" : "px-3 py-2")}>
                    {Object.entries(groupedMenuItems).map(([groupName, groupItems]) => (
                        <div key={groupName} className="space-y-1">
                            {!isSidebarCollapsed && (
                                <div className="px-3 py-1 flex items-center justify-between">
                                    <span className="text-[9px] font-mono font-bold uppercase tracking-[0.2em] text-muted-foreground/60">
                                        {groupName}
                                    </span>
                                    <div className="h-px flex-1 bg-white/[0.05] ml-2" />
                                </div>
                            )}
                            {groupItems.map((item) => {
                                const isActive = location.pathname === item.path;
                                return (
                                    <Magnetic key={item.path} range={30} strength={0.12} className="w-full">
                                        <Link
                                            to={item.path}
                                            title={isSidebarCollapsed ? item.label : undefined}
                                            onMouseEnter={playHoverSound}
                                            onClick={playClickSound}
                                            className={cn(
                                                "flex items-center rounded-xl transition-all duration-300 menu-item-premium group relative overflow-hidden w-full",
                                                isSidebarCollapsed ? "justify-center p-2 h-12" : "gap-3 px-3 py-2.5",
                                                isActive
                                                    ? "text-white font-semibold z-10"
                                                    : "text-muted-foreground hover:text-foreground hover:bg-white/[0.02]"
                                            )}
                                        >
                                            {isActive && (
                                                <motion.div
                                                    layoutId="sidebar-active-indicator"
                                                    className="absolute inset-0 bg-gradient-to-r from-primary/20 via-primary/10 to-transparent border-l-2 border-primary rounded-xl z-0"
                                                    transition={{ type: "spring", stiffness: 350, damping: 28 }}
                                                />
                                            )}
                                            <div className={cn(
                                                "flex items-center justify-center rounded-xl transition-all duration-300 w-8 h-8 relative z-10 shrink-0",
                                                isActive 
                                                    ? "bg-primary text-primary-foreground shadow-[0_0_15px_hsl(var(--primary)/0.4)]" 
                                                    : "bg-white/[0.04] border border-white/[0.06] group-hover:bg-primary/15 group-hover:text-primary group-hover:border-primary/30"
                                            )}>
                                                <item.icon className="h-4 w-4 transition-transform duration-300 group-hover:scale-110" />
                                            </div>
                                            {!isSidebarCollapsed && (
                                                <span className={cn(
                                                    "text-xs tracking-tight transition-all relative z-10 font-display flex-1 truncate",
                                                    isActive ? "font-bold text-white" : "font-medium group-hover:translate-x-0.5"
                                                )}>
                                                    {item.label}
                                                </span>
                                            )}
                                            {!isSidebarCollapsed && item.badgeCount && item.badgeCount > 0 ? (
                                                <span className="relative z-10 px-1.5 py-0.5 text-[9px] font-mono font-black rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30 animate-pulse">
                                                    {item.badgeCount}
                                                </span>
                                            ) : null}
                                        </Link>
                                    </Magnetic>
                                );
                            })}
                        </div>
                    ))}
                </nav>

                {!isSidebarCollapsed && (
                    <div className="mx-3 mb-2">
                        <ToolRackWidget />
                    </div>
                )}

                <div className={cn("border-t border-white/[0.06]", isSidebarCollapsed ? "p-2 flex justify-center" : "p-3")}>
                    <Magnetic range={30} strength={0.15} className="w-full">
                        <Button
                            variant="ghost"
                            title={isSidebarCollapsed ? "Encerrar Sessão" : undefined}
                            className={cn(
                                "rounded-xl text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition-all duration-300 border border-transparent hover:border-rose-500/20 w-full",
                                isSidebarCollapsed ? "w-11 h-11 p-0 flex items-center justify-center" : "justify-start gap-3 px-3 py-5"
                            )}
                            onClick={() => {
                                playClickSound();
                                handleLogout();
                            }}
                            onMouseEnter={playHoverSound}
                        >
                            <LogOut className="h-4 w-4" />
                            {!isSidebarCollapsed && <span className="text-xs font-display font-bold uppercase tracking-wider">Encerrar Sessão</span>}
                        </Button>
                    </Magnetic>
                </div>
            </aside>

            <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative z-10">
                <header className="min-h-[56px] md:h-[72px] safe-area-top shrink-0 glass-panel-pro backdrop-blur-2xl flex items-center justify-between px-3 md:px-8 sticky top-0 z-30 border-b border-white/[0.08] shadow-xl">
                    <div className="flex items-center gap-3 md:gap-6 flex-1 min-w-0">
                        {/* Topo Mobile estilo App Nativo: Logo + Nome da Tela Atual */}
                        <div className="lg:hidden flex items-center gap-2.5 min-w-0">
                            <img
                                src={settings?.logo_url || "/logo-bjl.png"}
                                alt={settings?.name || "BJL"}
                                className="h-8 w-8 object-contain rounded-xl border border-primary/40 bg-black/50 p-0.5 shrink-0"
                            />
                            <div className="flex flex-col min-w-0">
                                <h1 className="text-sm font-display font-black text-white leading-tight truncate">
                                    {currentSectionName}
                                </h1>
                                <span className="text-[9px] font-mono uppercase tracking-[0.18em] font-bold text-primary/80 truncate">
                                    {settings?.name || "BJL Planejados"}
                                </span>
                            </div>
                        </div>

                        <div className="hidden lg:flex items-center gap-3">
                            <div className="flex items-center gap-2 text-xs font-semibold">
                                <AnimatedTapeMeasure size="sm" className="w-8 h-6" />
                                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-amber-200 font-mono text-[10px]">
                                    BJL•OFICINA
                                </span>
                                <span className="text-white/20">/</span>
                                <span className="text-white font-display font-bold tracking-tight text-sm">{currentSectionName}</span>
                            </div>

                            <div className="h-4 w-px bg-white/10 mx-1" />

                            <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10px] font-mono font-semibold">
                                <AnimatedCabinet3D size="sm" className="w-4 h-4" />
                                <span>MARCENARIA ATIVA</span>
                            </div>
                        </div>

                        {/* Raycast / Linear Style Global Command Input */}
                        <Magnetic range={20} strength={0.15}>
                            <button 
                                onClick={() => {
                                    playClickSound();
                                    const e = new KeyboardEvent('keydown', {
                                        key: 'k',
                                        ctrlKey: true,
                                        metaKey: true,
                                        bubbles: true
                                    });
                                    document.dispatchEvent(e);
                                }}
                                onMouseEnter={playHoverSound}
                                className="hidden md:flex items-center justify-between gap-6 px-3.5 py-2 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] hover:border-primary/30 rounded-xl transition-all group min-w-[240px] lg:min-w-[300px]"
                            >
                                <div className="flex items-center gap-2.5">
                                    <Search className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                                    <span className="text-xs text-muted-foreground group-hover:text-white/90 font-medium tracking-tight transition-colors">
                                        Buscar clientes, OS, comandos...
                                    </span>
                                </div>
                                <div className="flex items-center gap-1 bg-black/40 px-1.5 py-0.5 rounded-md border border-white/10">
                                    <span className="text-[10px] font-mono font-bold text-primary">⌘K</span>
                                </div>
                            </button>
                        </Magnetic>
                    </div>

                    {/* Ações do Topo — Limpas e espaçosas no Mobile, completas no Desktop/Tablet */}
                    <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                        {/* Botão Mobile de Lançamento Rápido IA (1 toque!) */}
                        {role === 'admin' && (
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    window.dispatchEvent(new CustomEvent('open-bjl-quick-launch'));
                                }}
                                className="lg:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-500/20 active:bg-emerald-500/35 border border-emerald-500/40 text-emerald-300 font-display font-black text-[11px] uppercase tracking-wider active:scale-95 transition-all"
                                title="Lançamento Rápido com IA"
                            >
                                <Zap className="h-3.5 w-3.5 text-emerald-400 fill-emerald-400/30" />
                                <span>Rápido</span>
                            </button>
                        )}

                        {/* Busca rápida no Mobile */}
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                                playClickSound();
                                const e = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, metaKey: true, bubbles: true });
                                document.dispatchEvent(e);
                            }}
                            className="md:hidden h-9 w-9 rounded-xl bg-white/5 border border-white/10 text-muted-foreground hover:text-primary active:scale-95"
                            title="Pesquisar"
                        >
                            <Search className="h-4 w-4" />
                        </Button>

                        {/* Botão de Rotação: APENAS em Tablet/Desktop (ou se estiver girado, para sair). Nunca aparece no celular para evitar toque acidental! */}
                        {(isHorizontalForced || location.pathname === "/admin/medicao") && (
                            <div className={cn("items-center gap-1", isHorizontalForced ? "inline-flex" : "hidden md:inline-flex")}>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        playClickSound();
                                        toggleScreenOrientation();
                                    }}
                                    className={cn(
                                        "h-9 px-3 rounded-xl font-display font-black text-[11px] uppercase tracking-wider gap-1.5 transition-all",
                                        isHorizontalForced
                                            ? "bg-amber-500 text-black border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.35)]"
                                            : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40"
                                    )}
                                    title="Gira a tela em 90° para usar no Tablet com Teclado"
                                >
                                    <RotateCw className="h-3.5 w-3.5" />
                                    <span>{isHorizontalForced ? "Voltar Vertical" : "Virar Horizontal"}</span>
                                </Button>

                                {isHorizontalForced && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            playClickSound();
                                            flipHorizontalSide();
                                        }}
                                        className="h-9 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border-white/20 text-white font-black text-[10px] uppercase"
                                        title="Inverter o lado da tela horizontal"
                                    >
                                        ⇄ Inverter
                                    </Button>
                                )}
                            </div>
                        )}

                        {/* Global Quick Create Launcher (+ Ação Rápida) — Desktop/Tablet (no mobile fica no botão central + da barra inferior!) */}
                        <div className="hidden lg:block">
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        onClick={playClickSound}
                                        className="h-9 px-3.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-display font-bold text-xs gap-1.5 shadow-[0_0_20px_hsl(var(--primary)/0.25)] transition-all hover:scale-105"
                                    >
                                        <Plus className="h-4 w-4 stroke-[2.5]" />
                                        <span>Ação Rápida</span>
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-60 p-2 bg-[#0d0d12]/95 backdrop-blur-2xl border border-white/10 text-white rounded-2xl shadow-2xl z-50">
                                    <DropdownMenuLabel className="text-[9px] font-mono font-bold text-muted-foreground uppercase tracking-widest px-2.5 py-1.5">
                                        Criação Instantânea (1 Clique)
                                    </DropdownMenuLabel>
                                    <DropdownMenuItem onClick={() => navigate("/admin?new=true")} className="flex items-center gap-2.5 p-2 rounded-xl cursor-pointer hover:bg-primary/15 hover:text-primary text-xs font-semibold">
                                        <TrendingUp className="h-4 w-4 text-primary" />
                                        <span>Novo Negócio / Lead no CRM</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => navigate("/admin/orcamento?new=true")} className="flex items-center gap-2.5 p-2 rounded-xl cursor-pointer hover:bg-amber-500/15 hover:text-amber-400 text-xs font-semibold">
                                        <Calculator className="h-4 w-4 text-amber-400" />
                                        <span>Novo Orçamento com IA</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => navigate("/admin/medicao")} className="flex items-center gap-2.5 p-2 rounded-xl cursor-pointer hover:bg-amber-500/15 hover:text-amber-300 text-xs font-semibold">
                                        <Ruler className="h-4 w-4 text-amber-300" />
                                        <span>Nova Medição Tablet IA</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => navigate("/admin/ordem-servico?new=true")} className="flex items-center gap-2.5 p-2 rounded-xl cursor-pointer hover:bg-cyan-500/15 hover:text-cyan-400 text-xs font-semibold">
                                        <ClipboardList className="h-4 w-4 text-cyan-400" />
                                        <span>Nova Ordem de Serviço</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => navigate("/admin/tarefas?new=true")} className="flex items-center gap-2.5 p-2 rounded-xl cursor-pointer hover:bg-emerald-500/15 hover:text-emerald-400 text-xs font-semibold">
                                        <CheckSquare className="h-4 w-4 text-emerald-400" />
                                        <span>Nova Tarefa na Fábrica</span>
                                    </DropdownMenuItem>
                                    {role === 'admin' && (
                                        <>
                                            <DropdownMenuSeparator className="bg-white/10 my-1" />
                                            <DropdownMenuItem
                                                onClick={() => window.dispatchEvent(new CustomEvent('open-bjl-quick-launch'))}
                                                className="flex items-center gap-2.5 p-2 rounded-xl cursor-pointer bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-xs font-bold"
                                            >
                                                <Zap className="h-4 w-4 text-amber-400 fill-amber-400/30" />
                                                <span>Lançamento Rápido IA (Compra/Pix)</span>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => navigate("/admin/financeiro?new=true")} className="flex items-center gap-2.5 p-2 rounded-xl cursor-pointer hover:bg-purple-500/15 hover:text-purple-400 text-xs font-semibold">
                                                <DollarSign className="h-4 w-4 text-purple-400" />
                                                <span>Novo Lançamento Financeiro</span>
                                            </DropdownMenuItem>
                                        </>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>

                        <div className="h-5 w-px bg-white/10 hidden lg:block" />
                        
                        <div className="flex items-center gap-1">
                             <div className="hidden lg:flex items-center gap-1">
                                 <PWAInstallButton variant="minimal" className="mr-0.5" />
                                 <Magnetic range={25} strength={0.25}>
                                     <Button
                                         variant="ghost"
                                         size="icon"
                                         onClick={() => {
                                             playClickSound();
                                             setIsThemePanelOpen(true);
                                         }}
                                         onMouseEnter={playHoverSound}
                                         className="h-9 w-9 text-muted-foreground hover:text-primary rounded-xl transition-all relative group"
                                         title="Personalizar Tema"
                                     >
                                         <Palette className="h-4 w-4 group-hover:rotate-12 transition-transform duration-300" />
                                         <span className="absolute top-1.5 right-1.5 flex h-1.5 w-1.5">
                                             <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                                             <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-primary"></span>
                                         </span>
                                     </Button>
                                 </Magnetic>
                                 <Magnetic range={25} strength={0.25}>
                                     <Button
                                         variant="ghost"
                                         size="icon"
                                         onClick={toggleSounds}
                                         onMouseEnter={playHoverSound}
                                         className="h-9 w-9 text-muted-foreground hover:text-primary rounded-xl transition-all"
                                         title={soundsEnabled ? "Desativar Sons" : "Ativar Sons"}
                                     >
                                         {soundsEnabled ? <Volume2 className="h-4 w-4 text-primary" /> : <VolumeX className="h-4 w-4" />}
                                     </Button>
                                 </Magnetic>
                             </div>
                             <NotificationBell />
                             <div className="hidden lg:block">
                                 <Magnetic range={25} strength={0.25}>
                                     <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-9 w-9 text-muted-foreground hover:text-primary rounded-xl transition-all"
                                        onClick={() => {
                                            playClickSound();
                                            navigate("/admin/configuracoes");
                                        }}
                                        onMouseEnter={playHoverSound}
                                        title="Configurações"
                                    >
                                        <Settings className="h-4 w-4" />
                                    </Button>
                                 </Magnetic>
                             </div>
                        </div>
                    </div>
                </header>

                <main
                    ref={mainScrollRef}
                    style={
                        isHorizontalForced
                            ? {
                                  height: `${Math.max(200, rotatedViewport.height - 68)}px`,
                                  maxHeight: `${Math.max(200, rotatedViewport.height - 68)}px`,
                                  minHeight: 0,
                              }
                            : undefined
                    }
                    className={cn(
                        "flex-1 min-h-0 p-3 md:p-6 lg:p-8 overflow-y-auto overflow-x-hidden relative max-w-full overscroll-y-contain webkit-overflow-scrolling-touch",
                        isHorizontalForced ? "pb-36" : "pb-28 lg:pb-10"
                    )}
                >
                    {/* Faixa Executiva Compacta de Telemetria Financeira (Economiza espaço vertical no Tablet e Desktop) */}
                    {role === 'admin' && (todayDueCount > 0 || overdueCount > 0) && (
                        <div className="mb-4 px-3.5 py-2 rounded-2xl bg-[#1f1209]/90 border border-amber-500/30 backdrop-blur-xl flex flex-wrap items-center justify-between gap-2.5 relative z-20 shadow-lg">
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                                {todayDueCount > 0 && (
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-500/35 text-amber-300 font-mono text-[10px] font-black uppercase">
                                            <Clock className="h-3 w-3 animate-pulse" />
                                            Hoje ({todayDueCount})
                                        </span>
                                        <strong className="font-mono text-amber-400 text-xs">
                                            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(todayDueSum)}
                                        </strong>
                                        <button
                                            type="button"
                                            onClick={() => navigate('/admin/financeiro?today=true')}
                                            className="text-[10px] font-mono font-bold uppercase text-black bg-amber-400 hover:bg-amber-300 px-2.5 py-0.5 rounded-md transition-colors"
                                        >
                                            Ver Hoje
                                        </button>
                                    </div>
                                )}

                                {todayDueCount > 0 && overdueCount > 0 && (
                                    <div className="h-4 w-px bg-white/15 hidden sm:block" />
                                )}

                                {overdueCount > 0 && (
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/20 border border-rose-500/35 text-rose-300 font-mono text-[10px] font-black uppercase">
                                            <AlertTriangle className="h-3 w-3 animate-pulse" />
                                            Vencidas ({overdueCount})
                                        </span>
                                        <strong className="font-mono text-rose-400 text-xs">
                                            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(overdueSum)}
                                        </strong>
                                        <button
                                            type="button"
                                            onClick={() => navigate('/admin/financeiro?overdue=true')}
                                            className="text-[10px] font-mono font-bold uppercase text-white bg-rose-600 hover:bg-rose-500 px-2.5 py-0.5 rounded-md transition-colors"
                                        >
                                            Regularizar
                                        </button>
                                    </div>
                                )}
                            </div>
                            <span className="text-[9px] font-mono uppercase tracking-widest text-amber-200/50 hidden xl:inline">
                                Radar Financeiro BJL
                            </span>
                        </div>
                    )}

                    <div className="relative z-10 w-full">
                        <Outlet />
                    </div>
                </main>
            </div>

            {/* Barra de Navegação Inferior Nativa (Estilo Aplicativo iOS / Android) */}
            <nav className={cn(
                "fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-[#120b06]/95 backdrop-blur-2xl shadow-[0_-10px_40px_rgba(0,0,0,0.65)] safe-area-bottom",
                isHorizontalForced ? "hidden" : "lg:hidden"
            )}>
                <div className="grid grid-cols-5 items-center h-[64px] px-2 max-w-xl mx-auto">
                    <Link
                        to={role === 'admin' ? "/admin" : "/admin/ordem-servico"}
                        onClick={playClickSound}
                        className={cn(
                            "flex flex-col items-center justify-center h-full gap-1 transition-all active:scale-90",
                            (role === 'admin' ? location.pathname === "/admin" : location.pathname === "/admin/ordem-servico")
                                ? "text-primary font-bold"
                                : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        <TrendingUp className={cn("h-5 w-5 transition-transform", (role === 'admin' ? location.pathname === "/admin" : location.pathname === "/admin/ordem-servico") && "scale-110")} />
                        <span className="text-[10px] font-bold tracking-tight leading-none">{role === 'admin' ? "Início" : "OS"}</span>
                    </Link>

                    {role === 'admin' ? (
                        <Link
                            to="/admin/financeiro"
                            onClick={playClickSound}
                            className={cn(
                                "flex flex-col items-center justify-center h-full gap-1 transition-all active:scale-90 relative",
                                location.pathname === "/admin/financeiro"
                                    ? "text-primary font-bold"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            <div className="relative">
                                <DollarSign className={cn("h-5 w-5 transition-transform", location.pathname === "/admin/financeiro" && "scale-110")} />
                                {(overdueCount + todayDueCount) > 0 && (
                                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center shadow-md">
                                        {overdueCount + todayDueCount > 9 ? "9+" : overdueCount + todayDueCount}
                                    </span>
                                )}
                            </div>
                            <span className="text-[10px] font-bold tracking-tight leading-none">Financeiro</span>
                        </Link>
                    ) : (
                        <Link
                            to="/admin/medicao"
                            onClick={playClickSound}
                            className={cn(
                                "flex flex-col items-center justify-center h-full gap-1 transition-all active:scale-90",
                                location.pathname === "/admin/medicao"
                                    ? "text-primary font-bold"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            <Ruler className={cn("h-5 w-5 transition-transform", location.pathname === "/admin/medicao" && "scale-110")} />
                            <span className="text-[10px] font-bold tracking-tight leading-none">Medição</span>
                        </Link>
                    )}

                    {/* Botão Central Elevado (+) — Abre Bottom Sheet de Ações Rápidas */}
                    <div className="flex items-center justify-center -mt-5">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setIsQuickSheetOpen(true);
                            }}
                            aria-label="Ações Rápidas"
                            className="h-14 w-14 rounded-2xl bg-gradient-to-br from-amber-400 via-amber-500 to-amber-600 text-black flex items-center justify-center shadow-[0_8px_24px_rgba(245,158,11,0.45)] border-2 border-[#1b1109] active:scale-90 transition-transform"
                        >
                            <Plus className="h-7 w-7 stroke-[2.8]" />
                        </button>
                    </div>

                    <Link
                        to="/admin/tarefas"
                        onClick={playClickSound}
                        className={cn(
                            "flex flex-col items-center justify-center h-full gap-1 transition-all active:scale-90",
                            location.pathname === "/admin/tarefas"
                                ? "text-primary font-bold"
                                : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        <CheckSquare className={cn("h-5 w-5 transition-transform", location.pathname === "/admin/tarefas" && "scale-110")} />
                        <span className="text-[10px] font-bold tracking-tight leading-none">Tarefas</span>
                    </Link>

                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setIsSidebarOpen(true);
                        }}
                        className={cn(
                            "flex flex-col items-center justify-center h-full gap-1 transition-all text-muted-foreground hover:text-primary active:scale-90",
                            isSidebarOpen && "text-primary font-bold"
                        )}
                    >
                        <Menu className="h-5 w-5" />
                        <span className="text-[10px] font-bold tracking-tight leading-none">Menu</span>
                    </button>
                </div>
            </nav>

            {/* Bottom Sheet Nativo de Ações Rápidas (Mobile) */}
            <AnimatePresence>
                {isQuickSheetOpen && (
                    <>
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsQuickSheetOpen(false)}
                            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 lg:hidden"
                        />
                        <motion.div
                            initial={{ y: "100%" }}
                            animate={{ y: 0 }}
                            exit={{ y: "100%" }}
                            transition={{ type: "spring", damping: 28, stiffness: 280 }}
                            className="fixed left-0 right-0 bottom-0 z-50 bg-[#0d1018] border-t border-amber-500/30 rounded-t-3xl p-5 pb-7 safe-area-bottom shadow-[0_-20px_60px_rgba(0,0,0,0.85)] lg:hidden max-h-[85dvh] overflow-y-auto"
                        >
                            {/* Alça estilo App Nativo */}
                            <div className="w-10 h-1.5 rounded-full bg-white/20 mx-auto mb-4" />

                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <h3 className="text-sm font-display font-black uppercase tracking-wider text-white">
                                        Ações Rápidas
                                    </h3>
                                    <p className="text-[11px] text-slate-400">
                                        Toque para criar ou lançar em segundos
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsQuickSheetOpen(false)}
                                    className="h-9 w-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 active:scale-95"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            {/* Destaque Principal: Lançamento Rápido IA + Sócio IA */}
                            {role === 'admin' && (
                                <div className="grid grid-cols-1 gap-2.5 mb-4">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setIsQuickSheetOpen(false);
                                            window.dispatchEvent(new CustomEvent('open-bjl-quick-launch'));
                                        }}
                                        className="w-full p-3.5 rounded-2xl bg-gradient-to-r from-emerald-500/20 via-teal-500/15 to-emerald-500/10 border border-emerald-500/40 flex items-center gap-3.5 text-left active:scale-[0.98] transition-transform"
                                    >
                                        <div className="h-11 w-11 rounded-xl bg-emerald-500 text-black flex items-center justify-center shrink-0 shadow-lg shadow-emerald-500/30">
                                            <Zap className="h-5 w-5 fill-black" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <span className="text-sm font-black text-white block">Lançamento Rápido com IA</span>
                                            <span className="text-[11px] text-emerald-200/80 block truncate">
                                                Itaú (dia 20), Nubank (dia 14), Mercado Pago (dia 4) ou Pix
                                            </span>
                                        </div>
                                        <ChevronRight className="h-4 w-4 text-emerald-400 shrink-0" />
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setIsQuickSheetOpen(false);
                                            window.dispatchEvent(new CustomEvent('open-bjl-partner-ai'));
                                        }}
                                        className="w-full p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-amber-600/10 to-transparent border border-amber-500/40 flex items-center gap-3.5 text-left active:scale-[0.98] transition-transform"
                                    >
                                        <div className="h-11 w-11 rounded-xl bg-amber-500 text-black flex items-center justify-center shrink-0 shadow-lg shadow-amber-500/30">
                                            <Sparkles className="h-5 w-5 fill-black" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <span className="text-sm font-black text-white block">Consultar Sócio IA</span>
                                            <span className="text-[11px] text-amber-200/80 block truncate">
                                                Caixa, contas a vencer, margens e fábrica
                                            </span>
                                        </div>
                                        <ChevronRight className="h-4 w-4 text-amber-400 shrink-0" />
                                    </button>
                                </div>
                            )}

                            {/* Grade 2x3 de Atalhos Rápidos */}
                            <div className="grid grid-cols-2 gap-2.5">
                                {role === 'admin' && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setIsQuickSheetOpen(false);
                                            navigate("/admin/financeiro?new=true");
                                        }}
                                        className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2.5 text-left active:scale-95 transition-transform"
                                    >
                                        <div className="h-9 w-9 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center shrink-0">
                                            <DollarSign className="h-4 w-4" />
                                        </div>
                                        <span className="text-xs font-bold text-white leading-tight">Lançamento Manual</span>
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setIsQuickSheetOpen(false);
                                        navigate("/admin/medicao");
                                    }}
                                    className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2.5 text-left active:scale-95 transition-transform"
                                >
                                    <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                                        <Ruler className="h-4 w-4" />
                                    </div>
                                    <span className="text-xs font-bold text-white leading-tight">Medição IA</span>
                                </button>

                                {role === 'admin' && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setIsQuickSheetOpen(false);
                                            navigate("/admin/orcamento?new=true");
                                        }}
                                        className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2.5 text-left active:scale-95 transition-transform"
                                    >
                                        <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
                                            <Calculator className="h-4 w-4" />
                                        </div>
                                        <span className="text-xs font-bold text-white leading-tight">Novo Orçamento</span>
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setIsQuickSheetOpen(false);
                                        navigate("/admin/ordem-servico?new=true");
                                    }}
                                    className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2.5 text-left active:scale-95 transition-transform"
                                >
                                    <div className="h-9 w-9 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
                                        <ClipboardList className="h-4 w-4" />
                                    </div>
                                    <span className="text-xs font-bold text-white leading-tight">Nova OS</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setIsQuickSheetOpen(false);
                                        navigate("/admin/tarefas?new=true");
                                    }}
                                    className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2.5 text-left active:scale-95 transition-transform"
                                >
                                    <div className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                                        <CheckSquare className="h-4 w-4" />
                                    </div>
                                    <span className="text-xs font-bold text-white leading-tight">Nova Tarefa</span>
                                </button>

                                {role === 'admin' && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setIsQuickSheetOpen(false);
                                            navigate("/admin?new=true");
                                        }}
                                        className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2.5 text-left active:scale-95 transition-transform"
                                    >
                                        <div className="h-9 w-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                                            <TrendingUp className="h-4 w-4" />
                                        </div>
                                        <span className="text-xs font-bold text-white leading-tight">Nova Venda CRM</span>
                                    </button>
                                )}
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>

            {/* Gaveta de Navegação Mobile Completa (Drawer) */}
            <AnimatePresence>
                {isSidebarOpen && (
                    <>
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsSidebarOpen(false)}
                            className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 cursor-pointer lg:hidden"
                        />
                        <motion.div
                            initial={{ x: "-100%" }}
                            animate={{ x: 0 }}
                            exit={{ x: "-100%" }}
                            transition={{ type: "spring", damping: 26, stiffness: 220 }}
                            className="fixed left-0 top-0 bottom-0 w-[85vw] max-w-[340px] bg-background/95 backdrop-blur-2xl border-r border-white/10 z-50 p-5 safe-area-top safe-area-bottom shadow-2xl flex flex-col justify-between lg:hidden"
                        >
                            <div className="flex flex-col min-h-0 flex-1">
                                {/* Header da Gaveta */}
                                <div className="flex items-center justify-between pb-4 border-b border-white/10 shrink-0">
                                    <div className="flex items-center gap-3">
                                        <img src={settings?.logo_url || "/logo-bjl.png"} alt={settings?.name || "BJL"} className="h-10 w-10 object-contain rounded-full border border-primary/40 bg-black/40 p-0.5" />
                                        <div className="flex flex-col">
                                            <span className="text-base font-display font-black uppercase tracking-tight">{settings?.name?.split(' ')[0] || "BJL"}</span>
                                            <span className="text-[8px] font-mono uppercase tracking-[0.25em] font-black text-primary/70">{settings?.name?.split(' ').slice(1).join(' ') || "Planejados"}</span>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => setIsSidebarOpen(false)}
                                        className="p-2 rounded-xl bg-white/5 border border-white/10 text-muted-foreground hover:text-foreground transition-colors"
                                    >
                                        <X className="h-5 w-5" />
                                    </button>
                                </div>

                                {/* Perfil no topo do menu */}
                                <div className="my-3 p-3 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-between shrink-0">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="h-8 w-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                                            <UserCircle className="h-4 w-4" />
                                        </div>
                                        <div className="flex flex-col min-w-0">
                                            <span className="text-xs font-bold text-luxury truncate">
                                                {role === 'admin' ? 'Luiz Felipe Canedo' : userEmail?.split('@')[0]}
                                            </span>
                                            <span className="text-[9px] uppercase font-black text-primary/60 tracking-wider">
                                                {role === 'admin' ? 'Administrador' : 'Colaborador'}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Lista dos 10 Módulos com Rolagem Suave */}
                                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 py-1 hide-scrollbar">
                                    <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest px-2 py-1">Todos os Módulos</p>
                                    {menuItems.map((item) => {
                                        const isActive = location.pathname === item.path;
                                        return (
                                            <Link
                                                key={item.path}
                                                to={item.path}
                                                onClick={() => {
                                                    playClickSound();
                                                    setIsSidebarOpen(false);
                                                }}
                                                className={cn(
                                                    "flex items-center gap-3 px-3.5 py-3 rounded-2xl transition-all duration-300 relative font-medium group text-sm",
                                                    isActive 
                                                        ? "bg-primary/20 text-white border border-primary/40 font-bold shadow-[0_0_20px_rgba(var(--primary),0.15)]" 
                                                        : "text-muted-foreground hover:text-foreground hover:bg-white/5 border border-transparent"
                                                )}
                                            >
                                                <div className={cn(
                                                    "p-2 rounded-xl transition-all shrink-0",
                                                    isActive ? "bg-primary text-primary-foreground shadow-md" : "bg-white/5 text-muted-foreground group-hover:text-primary group-hover:bg-primary/10"
                                                )}>
                                                    <item.icon className="h-4 w-4" />
                                                </div>
                                                <span className="font-bold tracking-tight text-luxury flex-1">{item.label}</span>
                                                {item.emoji && <span className="text-xs">{item.emoji}</span>}
                                            </Link>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Ações Rápidas no Rodapé da Gaveta */}
                            <div className="pt-3 border-t border-white/10 space-y-2 shrink-0">
                                <div className="grid grid-cols-2 gap-2">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            playClickSound();
                                            setIsSidebarOpen(false);
                                            setIsThemePanelOpen(true);
                                        }}
                                        className="h-10 text-[10px] font-black uppercase tracking-wider rounded-xl border-white/10 bg-white/5 hover:bg-white/10 text-white flex items-center justify-center gap-1.5"
                                    >
                                        <Palette className="h-3.5 w-3.5 text-primary" /> Temas
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={toggleSounds}
                                        className="h-10 text-[10px] font-black uppercase tracking-wider rounded-xl border-white/10 bg-white/5 hover:bg-white/10 text-white flex items-center justify-center gap-1.5"
                                    >
                                        {soundsEnabled ? <Volume2 className="h-3.5 w-3.5 text-primary" /> : <VolumeX className="h-3.5 w-3.5" />}
                                        {soundsEnabled ? "Som On" : "Som Off"}
                                    </Button>
                                </div>
                                <div className="hidden md:block">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            playClickSound();
                                            setIsSidebarOpen(false);
                                            toggleScreenOrientation();
                                        }}
                                        className="w-full h-9 text-[10px] font-black uppercase tracking-wider rounded-xl border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 flex items-center justify-center gap-1.5"
                                    >
                                        <RotateCw className="h-3.5 w-3.5" />
                                        {isHorizontalForced ? "Voltar Tela Vertical" : "Modo Tablet Horizontal (90°)"}
                                    </Button>
                                </div>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        playClickSound();
                                        setIsSidebarOpen(false);
                                        handleLogout();
                                    }}
                                    className="w-full h-10 text-[10px] font-black uppercase tracking-wider rounded-xl text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors flex items-center justify-center gap-2"
                                >
                                    <LogOut className="h-3.5 w-3.5" /> Sair da Conta
                                </Button>
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>

            {/* Painel Lateral de Personalização de Temas */}
            <AnimatePresence>
                {isThemePanelOpen && (
                    <>
                        {/* Backdrop */}
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsThemePanelOpen(false)}
                            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 cursor-pointer"
                        />
                        {/* Panel */}
                        <motion.div
                            initial={{ x: "100%" }}
                            animate={{ x: 0 }}
                            exit={{ x: "100%" }}
                            transition={{ type: "spring", damping: 25, stiffness: 200 }}
                            className="fixed right-0 top-0 bottom-0 w-80 bg-background/95 backdrop-blur-2xl border-l border-white/10 z-50 p-6 shadow-2xl flex flex-col justify-between"
                        >
                            <div className="space-y-6">
                                <div className="flex justify-between items-center pb-4 border-b border-white/5">
                                    <div className="flex items-center gap-2">
                                        <Palette className="h-5 w-5 text-primary" />
                                        <h3 className="font-black text-sm uppercase tracking-wider text-foreground">Customizador de Tema</h3>
                                    </div>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setIsThemePanelOpen(false)}
                                        className="h-8 w-8 rounded-full border border-white/5 hover:bg-white/5"
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                </div>

                                <div className="space-y-4">
                                    <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Selecione uma Paleta de Cores</p>
                                    
                                    <div className="grid grid-cols-1 gap-3">
                                        {/* Oficina Madeira Nobre Card */}
                                        <button
                                            onClick={() => {
                                                playClickSound();
                                                setCurrentTheme("theme-gold");
                                            }}
                                            onMouseEnter={playHoverSound}
                                            className={cn(
                                                "w-full text-left p-4 rounded-2xl border transition-all duration-300 flex items-center justify-between group",
                                                currentTheme === "theme-gold" 
                                                    ? "bg-amber-500/15 border-amber-500/50 shadow-[0_0_15px_rgba(245,158,11,0.18)]" 
                                                    : "bg-white/5 border-white/5 hover:border-white/20 hover:bg-white/10"
                                            )}
                                        >
                                            <div className="space-y-1">
                                                <span className="font-bold text-xs text-foreground block group-hover:text-primary transition-colors">Oficina Madeira Nobre</span>
                                                <span className="text-[9px] uppercase font-black text-muted-foreground tracking-widest">Nogueira, Imbuia & Latão</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <div className="w-3.5 h-3.5 rounded-full bg-[#4e311a] border border-amber-400/40" />
                                                <div className="w-3.5 h-3.5 rounded-full bg-amber-500" />
                                            </div>
                                        </button>

                                        {/* Nordic Frost Card */}
                                        <button
                                            onClick={() => {
                                                playClickSound();
                                                setCurrentTheme("theme-emerald");
                                            }}
                                            onMouseEnter={playHoverSound}
                                            className={cn(
                                                "w-full text-left p-4 rounded-2xl border transition-all duration-300 flex items-center justify-between group",
                                                currentTheme === "theme-emerald" 
                                                    ? "bg-emerald-500/10 border-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.15)]" 
                                                    : "bg-white/5 border-white/5 hover:border-white/20 hover:bg-white/10"
                                            )}
                                        >
                                            <div className="space-y-1">
                                                <span className="font-bold text-xs text-foreground block group-hover:text-primary transition-colors">Floresta & Esmeralda</span>
                                                <span className="text-[9px] uppercase font-black text-muted-foreground tracking-widest">Verde Escuro Nobre & Esmeralda</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <div className="w-3.5 h-3.5 rounded-full bg-[#09221a] border border-emerald-400/40" />
                                                <div className="w-3.5 h-3.5 rounded-full bg-emerald-500" />
                                            </div>
                                        </button>

                                        {/* Midnight Navy Card */}
                                        <button
                                            onClick={() => {
                                                playClickSound();
                                                setCurrentTheme("theme-sapphire");
                                            }}
                                            onMouseEnter={playHoverSound}
                                            className={cn(
                                                "w-full text-left p-4 rounded-2xl border transition-all duration-300 flex items-center justify-between group",
                                                currentTheme === "theme-sapphire" 
                                                    ? "bg-blue-500/10 border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.15)]" 
                                                    : "bg-white/5 border-white/5 hover:border-white/20 hover:bg-white/10"
                                            )}
                                        >
                                            <div className="space-y-1">
                                                <span className="font-bold text-xs text-foreground block group-hover:text-primary transition-colors">Midnight Navy</span>
                                                <span className="text-[9px] uppercase font-black text-muted-foreground tracking-widest">Azul Escuro & Safira</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <div className="w-3.5 h-3.5 rounded-full bg-[#0a0f1d] border border-white/10" />
                                                <div className="w-3.5 h-3.5 rounded-full bg-blue-500" />
                                            </div>
                                        </button>

                                        {/* Cyberpunk Neo Card */}
                                        <button
                                            onClick={() => {
                                                playClickSound();
                                                setCurrentTheme("theme-amethyst");
                                            }}
                                            onMouseEnter={playHoverSound}
                                            className={cn(
                                                "w-full text-left p-4 rounded-2xl border transition-all duration-300 flex items-center justify-between group",
                                                currentTheme === "theme-amethyst" 
                                                    ? "bg-purple-500/10 border-purple-500/50 shadow-[0_0_15px_rgba(168,85,247,0.15)]" 
                                                    : "bg-white/5 border-white/5 hover:border-white/20 hover:bg-white/10"
                                            )}
                                        >
                                            <div className="space-y-1">
                                                <span className="font-bold text-xs text-foreground block group-hover:text-primary transition-colors">Cyberpunk Neo</span>
                                                <span className="text-[9px] uppercase font-black text-muted-foreground tracking-widest">Púrpura Profundo & Ametista</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <div className="w-3.5 h-3.5 rounded-full bg-[#07020d] border border-white/10" />
                                                <div className="w-3.5 h-3.5 rounded-full bg-purple-500" />
                                            </div>
                                        </button>
                                    </div>

                                    {/* UI Audio Feedback Controller */}
                                    <div className="pt-4 border-t border-white/5 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <div className="space-y-0.5">
                                                <span className="text-[10px] font-black uppercase text-muted-foreground tracking-widest block">Efeitos Sonoros</span>
                                                <span className="text-[9px] text-muted-foreground block">Clicks e toques digitais</span>
                                            </div>
                                            <button
                                                onClick={toggleSounds}
                                                className={cn(
                                                    "w-12 h-6 rounded-full p-1 transition-all duration-300 relative border border-white/10",
                                                    soundsEnabled ? "bg-primary" : "bg-white/5"
                                                )}
                                            >
                                                <motion.div
                                                    layout
                                                    className="w-3.5 h-3.5 rounded-full bg-white shadow-md"
                                                    style={{ float: soundsEnabled ? "right" : "left" }}
                                                />
                                            </button>
                                        </div>
                                    </div>
                                    </div>
                                </div>

                            <div className="border-t border-white/5 pt-4 text-center">
                                <p className="text-[8px] font-black uppercase text-muted-foreground tracking-[0.2em] leading-normal">
                                    BJL PLANEJADOS • LUXO & TECNOLOGIA<br />DESIGN SISTEMA V1.2
                                </p>
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>

            {/* Sócio IA Drawer Global (Exclusivo Admin) */}
            {role === 'admin' && <BJLPartnerChat />}

            {/* Lançamento Rápido Financeiro com IA Global (Exclusivo Admin) */}
            {role === 'admin' && <QuickLaunchAIDialog globalMode />}

            {/* Botões Flutuantes de Rolagem Rápida (Subir / Descer) quando em Modo Horizontal no Tablet */}
            {isHorizontalForced && (
                <div className="fixed right-4 bottom-20 z-50 flex flex-col gap-2">
                    <Button
                        type="button"
                        size="icon"
                        onClick={() => {
                            mainScrollRef.current?.scrollBy({
                                top: -320,
                                behavior: "smooth",
                            });
                        }}
                        className="h-11 w-11 rounded-2xl bg-black/85 hover:bg-primary text-amber-400 hover:text-black border border-amber-500/40 shadow-2xl"
                        title="Rolar página para cima"
                    >
                        <ChevronUp className="h-6 w-6" />
                    </Button>
                    <Button
                        type="button"
                        size="icon"
                        onClick={() => {
                            mainScrollRef.current?.scrollBy({
                                top: 320,
                                behavior: "smooth",
                            });
                        }}
                        className="h-11 w-11 rounded-2xl bg-black/85 hover:bg-primary text-amber-400 hover:text-black border border-amber-500/40 shadow-2xl"
                        title="Rolar página para baixo"
                    >
                        <ChevronDown className="h-6 w-6" />
                    </Button>
                </div>
            )}

            {/* High-Tech Floating Quick Actions Dock */}
            <div className="fixed bottom-6 right-6 z-40 hidden sm:flex items-center gap-2 p-1.5 glass-panel-pro rounded-2xl shadow-2xl border border-white/10">
                {role === 'admin' && (
                    <>
                        <button
                            onClick={() => {
                                window.dispatchEvent(new CustomEvent('open-bjl-quick-launch'));
                            }}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black font-black uppercase tracking-wider text-[11px] shadow-[0_0_20px_rgba(16,185,129,0.35)] transition-all hover:scale-105"
                            title="Lançamento Rápido IA (Ctrl+Shift+L)"
                        >
                            <Zap className="h-3.5 w-3.5 fill-black" />
                            <span>Lançar Rápido</span>
                        </button>
                        <button
                            onClick={() => {
                                window.dispatchEvent(new CustomEvent('open-bjl-partner-ai'));
                            }}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black uppercase tracking-wider text-[11px] shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all hover:scale-105"
                            title="Abrir Sócio IA (Ctrl+J)"
                        >
                            <Sparkles className="h-3.5 w-3.5 fill-black" />
                            <span>Sócio IA</span>
                            <span className="text-[9px] font-mono opacity-75 ml-0.5">⌘J</span>
                        </button>
                    </>
                )}
                <Link
                    to="/admin/medicao"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-bold transition-all hover:scale-105"
                >
                    <Ruler className="h-3.5 w-3.5" />
                    <span>Medição</span>
                </Link>
                <Link
                    to="/admin/orcamento"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 text-xs font-semibold transition-all hover:scale-105"
                >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Orçamento</span>
                </Link>
                <Link
                    to="/admin/tarefas"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-foreground border border-white/5 text-xs font-semibold transition-all hover:scale-105"
                >
                    <CheckSquare className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Tarefa</span>
                </Link>
                <button
                    onClick={() => {
                        const e = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, metaKey: true, bubbles: true });
                        document.dispatchEvent(e);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-muted-foreground text-xs font-medium transition-all"
                    title="Buscar (Ctrl+K)"
                >
                    <Search className="h-3.5 w-3.5" />
                    <span className="text-[10px] font-mono opacity-70">⌘K</span>
                </button>
            </div>
        </div>
    );
};

export default MainLayout;
