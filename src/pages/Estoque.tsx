import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Plus, Minus, ShoppingCart, Truck, AlertTriangle, Package, Layers, Search, ShieldCheck, KeyRound, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { getLocalDateISO } from "@/lib/salesUtils";
import { toast } from "sonner";
import { Product } from "@/types/product";
import ProductTable from "@/components/crm/ProductTable";
import ProductFormDialog from "@/components/crm/ProductFormDialog";
import { InboundInvoiceDialog } from "@/components/financeiro/InboundInvoiceDialog";
import { classifyWoodworkingItem, normalizeText } from "@/lib/stockMatcher";
import { supabase } from "@/lib/supabase";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import { MagicButton } from "@/components/ui/magic-button";
import { cn } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MdfOffcutsManager } from "@/components/estoque/MdfOffcutsManager";
import { useUserRole } from "@/hooks/useUserRole";
import { ModuleHeader } from "@/components/ui/ModuleHeader";
import { AnimatedLumberRack, AnimatedOffcutsPuzzle } from "@/components/ui/SectorArt";

const Estoque = () => {
    const { isAdmin } = useUserRole();
    const [activeTab, setActiveTab] = useState<string>("insumos");
    const [products, setProducts] = useState<Product[]>([]);
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [isInboundInvoiceOpen, setIsInboundInvoiceOpen] = useState(false);
    const [editingProduct, setEditingProduct] = useState<Product | null>(null);
    const [showOnlyLowStock, setShowOnlyLowStock] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [orderModalProduct, setOrderModalProduct] = useState<Product | null>(null);
    const [orderModalQty, setOrderModalQty] = useState<number>(1);
    const [orderModalSupplier, setOrderModalSupplier] = useState<string>("A DEFINIR");
    const [isSubmittingOrder, setIsSubmittingOrder] = useState<boolean>(false);

    useEffect(() => {
        fetchProducts();
    }, []);

    const fetchProducts = async () => {
        try {
            const { data, error } = await supabase
                .from('inventory')
                .select('*');

            if (error) throw error;

            const mappedProducts: Product[] = (data || []).map(p => ({
                id: p.id,
                idEstoque: p.id_estoque,
                name: p.name,
                unitPrice: Number(p.unit_price),
                quantity: Number(p.quantity),
                minStockLevel: Number(p.min_stock_level)
            }));

            // Sort by idEstoque (numeric sort)
            mappedProducts.sort((a, b) => {
                const idA = parseInt(a.idEstoque || "999");
                const idB = parseInt(b.idEstoque || "999");
                return idA - idB;
            });

            setProducts(mappedProducts);
        } catch (error) {
            console.error('Error fetching products:', error);
            toast.error("Erro ao carregar estoque.");
        }
    };

    const handleNewProduct = () => {
        setEditingProduct(null);
        setIsDialogOpen(true);
    };

    const handleEditProduct = (product: Product) => {
        setEditingProduct(product);
        setIsDialogOpen(true);
    };

    const handleDeleteProduct = async (id: string) => {
        if (!window.confirm("Tem certeza que deseja remover este produto do estoque?")) return;
        try {
            const { error } = await supabase
                .from('inventory')
                .delete()
                .eq('id', id);

            if (error) throw error;

            setProducts(products.filter(p => p.id !== id));
            toast.success("Produto removido do estoque!");
        } catch (error) {
            console.error('Error deleting product:', error);
            toast.error("Erro ao remover produto.");
        }
    };

    const handleSubmit = async (productData: Omit<Product, "id">) => {
        try {
            const newProduct = {
                id_estoque: productData.idEstoque,
                name: productData.name,
                unit_price: productData.unitPrice,
                quantity: productData.quantity,
                min_stock_level: productData.minStockLevel
            };

            const { data, error } = await supabase
                .from('inventory')
                .insert([newProduct])
                .select()
                .single();

            if (error) throw error;

            if (data) {
                const createdProduct: Product = {
                    id: data.id,
                    idEstoque: data.id_estoque,
                    name: data.name,
                    unitPrice: Number(data.unit_price),
                    quantity: Number(data.quantity),
                    minStockLevel: Number(data.min_stock_level)
                };
                setProducts([createdProduct, ...products].sort((a, b) => a.name.localeCompare(b.name)));
            }
            toast.success("Produto adicionado!");
        } catch (error) {
            console.error('Error adding product:', error);
            toast.error("Erro ao adicionar produto.");
        }
    };

    const handleUpdate = async (id: string, updates: Partial<Product>) => {
        try {
            const updateData: any = {};
            if (updates.idEstoque !== undefined) updateData.id_estoque = updates.idEstoque;
            if (updates.name) updateData.name = updates.name;
            if (updates.unitPrice !== undefined) updateData.unit_price = updates.unitPrice;
            if (updates.quantity !== undefined) updateData.quantity = updates.quantity;
            if (updates.minStockLevel !== undefined) updateData.min_stock_level = updates.minStockLevel;

            const { error } = await supabase
                .from('inventory')
                .update(updateData)
                .eq('id', id);

            if (error) throw error;

            setProducts(products.map(p =>
                p.id === id ? { ...p, ...updates } : p
            ));
            toast.success("Produto atualizado!");
        } catch (error) {
            console.error('Error updating product:', error);
            toast.error("Erro ao atualizar produto.");
        }
    };

    const handleUnifyDuplicatesWithAI = async () => {
        const groups = new Map<string, Product[]>();
        for (const p of products) {
            const cls = classifyWoodworkingItem(p.name);
            const key = cls.signature || `name:${normalizeText(p.name)}`;
            const arr = groups.get(key) || [];
            arr.push(p);
            groups.set(key, arr);
        }

        const duplicateGroups = Array.from(groups.values()).filter((g) => g.length > 1);
        if (duplicateGroups.length === 0) {
            toast.success("O estoque já está 100% limpo e sem itens duplicados!");
            return;
        }

        let mergedCount = 0;
        try {
            for (const grp of duplicateGroups) {
                // Mantém o item com código curto (#1..#50) ou o primeiro cadastrado
                const sorted = [...grp].sort((a, b) => {
                    const cA = (a.idEstoque || "999999").trim();
                    const cB = (b.idEstoque || "999999").trim();
                    const shortA = cA.length <= 2 ? 0 : 1;
                    const shortB = cB.length <= 2 ? 0 : 1;
                    if (shortA !== shortB) return shortA - shortB;
                    return b.quantity - a.quantity;
                });

                const primary = sorted[0];
                const duplicates = sorted.slice(1);
                const totalQty = sorted.reduce((acc, item) => acc + Number(item.quantity || 0), 0);
                const latestPrice =
                    sorted.find((i) => i.id !== primary.id && Number(i.unitPrice) > 0)?.unitPrice ||
                    primary.unitPrice;

                await supabase
                    .from("inventory")
                    .update({
                        quantity: totalQty,
                        unit_price: latestPrice,
                    })
                    .eq("id", primary.id);

                const idsToDelete = duplicates.map((d) => d.id);
                await supabase.from("inventory").delete().in("id", idsToDelete);
                mergedCount += idsToDelete.length;
            }

            await fetchProducts();
            toast.success(
                `IA unificou ${mergedCount} ${
                    mergedCount === 1 ? "item duplicado" : "itens duplicados"
                } somando as quantidades automaticamente!`
            );
        } catch (err) {
            console.error("Erro ao unificar duplicados:", err);
            toast.error("Erro ao unificar itens duplicados.");
        }
    };

    const handleOrderProduct = (product: Product) => {
        const suggested =
            product.quantity < product.minStockLevel
                ? Math.max(1, product.minStockLevel - product.quantity)
                : 1;
        setOrderModalProduct(product);
        setOrderModalQty(suggested);
        setOrderModalSupplier("A DEFINIR");
    };

    const handleConfirmOrderProduct = async () => {
        if (!orderModalProduct || isSubmittingOrder) return;
        const quantity = Math.floor(Number(orderModalQty));
        if (isNaN(quantity) || quantity <= 0) {
            toast.error("Informe uma quantidade válida maior que zero.");
            return;
        }

        setIsSubmittingOrder(true);
        try {
            const newOrder = {
                product: orderModalProduct.name,
                quantity,
                unit_price: orderModalProduct.unitPrice,
                total_value: orderModalProduct.unitPrice * quantity,
                client: "REPOSIÇÃO MANUAL",
                supplier: orderModalSupplier || "A DEFINIR",
                order_date: getLocalDateISO(),
                status: "pendente",
            };

            const { error } = await supabase.from("weekly_orders").insert([newOrder]);
            if (error) throw error;

            toast.success(`Pedido de ${quantity}x "${orderModalProduct.name}" enviado para a lista da semana!`);
            setOrderModalProduct(null);
        } catch (error) {
            console.error("Error ordering product:", error);
            toast.error("Erro ao registrar pedido.");
        } finally {
            setIsSubmittingOrder(false);
        }
    };

    const filteredProducts = products.filter(p => {
        const matchesLowStock = showOnlyLowStock ? p.quantity < p.minStockLevel : true;
        if (!matchesLowStock) return false;
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
            p.name.toLowerCase().includes(q) ||
            (p.idEstoque || "").toLowerCase().includes(q)
        );
    });

    const totalInventoryValue = products.reduce((acc, p) => acc + (p.quantity * p.unitPrice), 0);
    const lowStockCount = products.filter(p => p.quantity < p.minStockLevel).length;
    const totalItems = products.length;
    const stockHealthPercent = totalItems > 0 ? Math.round(((totalItems - lowStockCount) / totalItems) * 100) : 100;

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat("pt-BR", {
            style: "currency",
            currency: "BRL",
        }).format(value);
    };

    return (
        <div className="space-y-6">
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-6">
                <ModuleHeader
                    badge={activeTab === "insumos" ? "STOCK.ENGINE // ALMOXARIFADO" : "STOCK.ENGINE // RETALHOS MDF"}
                    statusLabel={activeTab === "insumos" ? `${totalItems} Itens Catalogados` : "Aproveitamento de Chapas"}
                    title="Controle de"
                    highlight="Estoque"
                    subtitle="Gestão de chapas de MDF, ferragens, fitas de borda, sobras reutilizáveis e alertas de reposição."
                    art={
                        activeTab === "insumos" ? (
                            <AnimatedLumberRack size="md" className="w-20 h-16" />
                        ) : (
                            <AnimatedOffcutsPuzzle size="md" className="w-20 h-16" />
                        )
                    }
                    actions={
                        <div className="flex flex-wrap items-center gap-3 max-w-full">
                            <TabsList className="glass-panel-pro p-1 rounded-2xl h-11 max-w-full overflow-x-auto hide-scrollbar">
                                <TabsTrigger 
                                    value="insumos" 
                                    className="rounded-xl px-4 font-bold text-xs gap-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all"
                                >
                                    <Package className="h-4 w-4" />
                                    Insumos & Ferragens
                                </TabsTrigger>
                                <TabsTrigger 
                                    value="retalhos" 
                                    className="rounded-xl px-4 font-bold text-xs gap-2 data-[state=active]:bg-amber-500 data-[state=active]:text-black transition-all"
                                >
                                    <Layers className="h-4 w-4" />
                                    Sobras & Retalhos MDF
                                </TabsTrigger>
                            </TabsList>

                            {activeTab === "insumos" && (
                                <>
                                    <Button
                                        variant="outline"
                                        onClick={handleUnifyDuplicatesWithAI}
                                        className="h-11 rounded-2xl border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-black uppercase tracking-wider text-xs px-4 gap-2"
                                        title="Unificar automaticamente itens iguais vindos de fornecedores diferentes (ex: Bruta vs C&D)"
                                    >
                                        <Sparkles className="h-4 w-4 text-emerald-400" />
                                        Unificar Duplicados (IA)
                                    </Button>
                                    <Button
                                        variant="outline"
                                        onClick={() => setIsInboundInvoiceOpen(true)}
                                        className="h-11 rounded-2xl border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-black uppercase tracking-wider text-xs px-4 gap-2"
                                    >
                                        <KeyRound className="h-4 w-4 text-amber-400" />
                                        Entrada de Nota s/ XML
                                    </Button>
                                    <MagicButton onClick={handleNewProduct} className="gap-1.5 h-11 px-6 shadow-xl shadow-primary/20">
                                        <Plus className="h-4 w-4" />
                                        Novo Insumo
                                    </MagicButton>
                                </>
                            )}
                        </div>
                    }
                />

                {/* ABA 1: INSUMOS & FERRAGENS */}
                <TabsContent value="insumos" className="space-y-6 mt-0">
                    {/* STOCK HUD BENTO */}
                    <div className={cn("grid gap-4", isAdmin ? "grid-cols-1 md:grid-cols-4" : "grid-cols-1 md:grid-cols-3")}>
                        {isAdmin && (
                            <div className="executive-card border-metallic p-5 rounded-2xl relative overflow-hidden group">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Patrimônio Imobilizado</span>
                                    <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                                        <Truck className="h-4 w-4" />
                                    </div>
                                </div>
                                <h3 className="text-2xl font-display font-black text-primary tracking-tight font-tech tabular-nums">
                                    <AnimatedCounter value={totalInventoryValue} formatter={formatCurrency} />
                                </h3>
                                <p className="text-[10px] text-muted-foreground/70 mt-1">Valor total dos insumos estocados</p>
                            </div>
                        )}

                        <div className="executive-card border-metallic p-5 rounded-2xl relative overflow-hidden group">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Alertas de Reposição</span>
                                <div className={cn("p-2 rounded-xl border", lowStockCount > 0 ? "bg-rose-500/10 text-rose-400 border-rose-500/20" : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20")}>
                                    <AlertTriangle className="h-4 w-4" />
                                </div>
                            </div>
                            <h3 className={cn("text-2xl font-display font-black tracking-tight font-tech tabular-nums", lowStockCount > 0 ? "text-rose-400" : "text-emerald-400")}>
                                <AnimatedCounter value={lowStockCount} />
                                <span className="text-xs font-bold uppercase ml-2 text-muted-foreground">SKUs críticos</span>
                            </h3>
                            <p className="text-[10px] text-muted-foreground/70 mt-1">Abaixo do estoque mínimo</p>
                        </div>

                        <div className="executive-card border-metallic p-5 rounded-2xl relative overflow-hidden group">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Catálogo Ativo</span>
                                <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
                                    <Package className="h-4 w-4" />
                                </div>
                            </div>
                            <h3 className="text-2xl font-display font-black text-foreground tracking-tight font-tech tabular-nums">
                                <AnimatedCounter value={totalItems} />
                                <span className="text-xs font-bold uppercase ml-2 text-muted-foreground">Produtos</span>
                            </h3>
                            <p className="text-[10px] text-muted-foreground/70 mt-1">Ferragens, chapas e acessórios</p>
                        </div>

                        <div className="executive-card border-metallic p-5 rounded-2xl relative overflow-hidden group">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Saúde Operacional</span>
                                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                    <ShieldCheck className="h-4 w-4" />
                                </div>
                            </div>
                            <div className="flex items-baseline gap-2">
                                <h3 className="text-2xl font-display font-black text-emerald-400 tracking-tight font-tech tabular-nums">
                                    {stockHealthPercent}%
                                </h3>
                                <span className="text-[10px] font-bold uppercase text-muted-foreground">Abastecido</span>
                            </div>
                            <div className="w-full h-1.5 bg-white/[0.05] rounded-full overflow-hidden mt-2">
                                <div
                                    className={cn("h-full rounded-full transition-all duration-700", stockHealthPercent >= 80 ? "bg-emerald-500" : stockHealthPercent >= 50 ? "bg-amber-500" : "bg-rose-500")}
                                    style={{ width: `${stockHealthPercent}%` }}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="executive-card border-metallic rounded-3xl overflow-hidden">
                        <div className="p-5 border-b border-white/[0.06] bg-white/[0.01] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div>
                                <h3 className="text-base font-display font-bold tracking-tight uppercase text-foreground">Itens em Catálogo</h3>
                                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                                    Exibindo <span className="font-tech text-primary">{filteredProducts.length}</span> de <span className="font-tech">{totalItems}</span> insumos
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <div className="relative w-full sm:w-64">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                                    <Input
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Buscar por nome ou #código..."
                                        className="pl-9 h-9 rounded-xl bg-white/[0.03] border-white/10 text-xs focus-visible:ring-primary/30"
                                    />
                                </div>
                                <Button
                                    variant={showOnlyLowStock ? "destructive" : "outline"}
                                    size="sm"
                                    onClick={() => setShowOnlyLowStock(!showOnlyLowStock)}
                                    className={cn(
                                        "text-[10px] font-black uppercase tracking-widest h-9 rounded-xl px-3.5 transition-all",
                                        !showOnlyLowStock && "border-white/10 bg-white/[0.02] hover:bg-white/[0.06]"
                                    )}
                                >
                                    <AlertTriangle className="h-3.5 w-3.5 mr-1.5" />
                                    {showOnlyLowStock ? `Reposição (${lowStockCount})` : "Filtrar Críticos"}
                                </Button>
                            </div>
                        </div>
                        <div className="p-5">
                            <ProductTable
                                products={filteredProducts}
                                onEdit={handleEditProduct}
                                onDelete={handleDeleteProduct}
                                onOrder={handleOrderProduct}
                                isAdmin={isAdmin}
                            />
                        </div>
                    </div>

                    <ProductFormDialog
                        open={isDialogOpen}
                        onOpenChange={setIsDialogOpen}
                        onSubmit={handleSubmit}
                        onUpdate={handleUpdate}
                        editingProduct={editingProduct}
                        isAdmin={isAdmin}
                    />

                    <InboundInvoiceDialog
                        open={isInboundInvoiceOpen}
                        onOpenChange={setIsInboundInvoiceOpen}
                        onSuccess={fetchProducts}
                    />

                    {/* Mini-Modal Moderno para Pedir Reposição no Estoque (substitui window.prompt) */}
                    <Dialog open={!!orderModalProduct} onOpenChange={(open) => !open && setOrderModalProduct(null)}>
                        <DialogContent className="sm:max-w-[430px] rounded-3xl border border-amber-500/30 bg-[#0d0d12]/95 backdrop-blur-2xl text-white shadow-2xl">
                            <DialogHeader>
                                <div className="flex items-center gap-3">
                                    <div className="h-10 w-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                                        <ShoppingCart className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <DialogTitle className="text-base font-black uppercase tracking-tight text-white">
                                            Enviar p/ Pedidos da Semana
                                        </DialogTitle>
                                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mt-0.5">
                                            Reposição rápida de almoxarifado
                                        </p>
                                    </div>
                                </div>
                            </DialogHeader>

                            {orderModalProduct && (
                                <div className="space-y-5 py-2">
                                    <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-1">
                                        <span className="text-[10px] font-mono font-bold uppercase text-primary">
                                            SKU #{orderModalProduct.idEstoque || "-"} • Saldo atual: {orderModalProduct.quantity} un (Mín: {orderModalProduct.minStockLevel})
                                        </span>
                                        <p className="text-sm font-black uppercase text-white leading-snug">
                                            {orderModalProduct.name}
                                        </p>
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                                            Quantidade para Pedir
                                        </Label>
                                        <div className="flex items-center gap-2">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="icon"
                                                onClick={() => setOrderModalQty((q) => Math.max(1, (Number(q) || 1) - 1))}
                                                className="h-12 w-12 rounded-2xl bg-white/5 border-white/10 hover:bg-white/10 text-white shrink-0"
                                            >
                                                <Minus className="h-4 w-4" />
                                            </Button>
                                            <Input
                                                type="number"
                                                min={1}
                                                value={orderModalQty}
                                                onChange={(e) => setOrderModalQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                                                className="h-12 rounded-2xl bg-black/40 border-white/15 text-center font-mono font-black text-lg text-white"
                                            />
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="icon"
                                                onClick={() => setOrderModalQty((q) => (Number(q) || 0) + 1)}
                                                className="h-12 w-12 rounded-2xl bg-white/5 border-white/10 hover:bg-white/10 text-white shrink-0"
                                            >
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <div className="flex items-center gap-1.5 pt-1">
                                            {[2, 5, 10, 20].map((add) => (
                                                <button
                                                    key={add}
                                                    type="button"
                                                    onClick={() => setOrderModalQty((q) => (Number(q) || 0) + add)}
                                                    className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-primary/15 border border-white/10 hover:border-primary/30 text-[10px] font-mono font-bold text-slate-300 hover:text-primary transition-colors"
                                                >
                                                    +{add} un
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                                            Fornecedor Preferencial
                                        </Label>
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                            {["A DEFINIR", "CHM Morais", "BRUTA", "OUTROS"].map((sup) => (
                                                <button
                                                    key={sup}
                                                    type="button"
                                                    onClick={() => setOrderModalSupplier(sup)}
                                                    className={cn(
                                                        "py-2 px-2 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all truncate",
                                                        orderModalSupplier === sup
                                                            ? "bg-primary text-primary-foreground border-primary shadow-md"
                                                            : "bg-white/[0.03] text-muted-foreground border-white/10 hover:text-white hover:bg-white/[0.07]"
                                                    )}
                                                >
                                                    {sup}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {isAdmin && orderModalProduct.unitPrice > 0 && (
                                        <div className="flex items-center justify-between px-4 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs">
                                            <span className="font-bold uppercase text-amber-200/80 text-[10px]">Previsão de Custo:</span>
                                            <span className="font-mono font-black text-amber-400 text-sm">
                                                {formatCurrency(orderModalProduct.unitPrice * (Number(orderModalQty) || 1))}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            )}

                            <DialogFooter className="gap-2 sm:gap-2">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    onClick={() => setOrderModalProduct(null)}
                                    className="rounded-xl font-black uppercase text-[10px] text-slate-400 hover:text-white"
                                >
                                    Cancelar
                                </Button>
                                <Button
                                    type="button"
                                    disabled={isSubmittingOrder}
                                    onClick={handleConfirmOrderProduct}
                                    className="rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black uppercase text-[11px] px-6 h-11 gap-1.5 shadow-lg shadow-emerald-600/20"
                                >
                                    <ShoppingCart className="h-4 w-4" />
                                    {isSubmittingOrder ? "Enviando..." : "Confirmar Pedido"}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>

                    {/* Floating Action Button for Mobile */}
                    <Button
                        onClick={handleNewProduct}
                        className="lg:hidden fixed bottom-24 right-6 h-14 w-14 rounded-full shadow-2xl z-40 gap-0 p-0 flex items-center justify-center animate-in fade-in zoom-in duration-300"
                        size="icon"
                    >
                        <Plus className="h-7 w-7" />
                    </Button>
                </TabsContent>

                {/* ABA 2: SOBRAS & RETALHOS DE MDF */}
                <TabsContent value="retalhos" className="mt-0">
                    <MdfOffcutsManager />
                </TabsContent>
            </Tabs>
        </div>
    );
};

export default Estoque;

