import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { getLocalDateISO } from "@/lib/salesUtils";
import { toast } from "sonner";

export interface Material {
    id: string;
    name: string;
    category: string;
    supplier?: string;
    unit: string;
    unit_price: number;
}

export interface DeletedMaterialMeta {
    unlinkedBudgetItemIds: string[];
    usedFallbackHide: boolean;
}

const DELETED_MATERIALS_LOCAL_KEY = "bjl_permanently_deleted_materials_v1";
const DELETED_MATERIALS_CLOUD_KEY = "permanently_deleted_budget_materials";

const readLocalDeletedMaterialIds = (): string[] => {
    if (typeof window === "undefined") return [];
    try {
        const raw = localStorage.getItem(DELETED_MATERIALS_LOCAL_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
        return [];
    }
};

const persistDeletedMaterialIds = async (ids: string[]) => {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (typeof window !== "undefined") {
        localStorage.setItem(DELETED_MATERIALS_LOCAL_KEY, JSON.stringify(unique));
    }
    try {
        await supabase
            .from("api_settings")
            .upsert(
                [{ key_name: DELETED_MATERIALS_CLOUD_KEY, key_value: JSON.stringify(unique) }],
                { onConflict: "key_name" }
            );
    } catch (e) {
        console.warn("Aviso ao sincronizar lista de materiais ocultos:", e);
    }
};

export interface BudgetItem {
    id?: string;
    material_id: string;
    quantity: number;
    unit_price_at_time: number;
    total_price: number;
    custom_description?: string;
    material?: Material;
}

export interface Budget {
    id: string;
    client_name: string;
    project_name: string;
    status: string;
    days_estimated: number;
    markup_factor: number;
    card_fee_percent: number;
    total_cost: number;
    total_value: number;
    notes: string;
    created_at: string;
    items?: BudgetItem[];
    production_priority?: number;
    production_status?: 'aguardando' | 'corte' | 'montagem' | 'acabamento' | 'pronto' | 'entregue';
    priority_level?: 'baixa' | 'normal' | 'alta' | 'urgente';
    production_notes?: string;
    production_date?: string;
    sale_id?: string | null;
}

export function useBudgets() {
    const queryClient = useQueryClient();

    // Fetch Materials using React Query (filtrando itens excluídos permanentemente)
    const { data: materials = [], refetch: fetchMaterials } = useQuery<Material[]>({
        queryKey: ["materials"],
        queryFn: async () => {
            const [matRes, cloudKeyVal] = await Promise.all([
                supabase
                    .from('budget_materials')
                    .select('*')
                    .order('category', { ascending: true }),
                (async (): Promise<string | null> => {
                    try {
                        const { data } = await supabase
                            .from('api_settings')
                            .select('key_value')
                            .eq('key_name', DELETED_MATERIALS_CLOUD_KEY)
                            .maybeSingle();
                        return data?.key_value || null;
                    } catch {
                        return null;
                    }
                })(),
            ]);

            if (matRes.error) {
                console.error("Error fetching materials:", matRes.error);
                throw matRes.error;
            }

            let cloudHiddenIds: string[] = [];
            if (cloudKeyVal) {
                try {
                    const parsed = JSON.parse(cloudKeyVal);
                    if (Array.isArray(parsed)) cloudHiddenIds = parsed.filter(Boolean);
                } catch {
                    // ignore malformed json
                }
            }

            const localHiddenIds = readLocalDeletedMaterialIds();
            const mergedHidden = new Set<string>([...localHiddenIds, ...cloudHiddenIds]);
            if (typeof window !== "undefined" && mergedHidden.size !== localHiddenIds.length) {
                localStorage.setItem(
                    DELETED_MATERIALS_LOCAL_KEY,
                    JSON.stringify(Array.from(mergedHidden))
                );
            }

            return (matRes.data || []).filter((m: Material) => !mergedHidden.has(m.id));
        },
        staleTime: 1000 * 60 * 5, // Cache for 5 minutes
    });

    // Fetch Budgets using React Query
    const { data: budgets = [], isLoading: loading, refetch: fetchBudgets } = useQuery<Budget[]>({
        queryKey: ["budgets"],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('budgets')
                .select('*, budget_items(*, budget_materials(*))')
                .order('created_at', { ascending: false });
            if (error) {
                console.error("Error fetching budgets:", error);
                throw error;
            }
            return data || [];
        },
        staleTime: 1000 * 60 * 5, // Cache for 5 minutes
    });

    const syncBudgetToSale = async (savedBudget: any, options?: { forceReopen?: boolean }) => {
        try {
            let existingSale: any = null;

            // 1. Procurar por budget_id (vínculo exato deste orçamento)
            if (savedBudget.id) {
                const { data: byBudget } = await supabase
                    .from('sales')
                    .select('id, status, closed_date, client_phone, client_email, product, budget_id')
                    .eq('budget_id', savedBudget.id)
                    .maybeSingle();
                if (byBudget) existingSale = byBudget;
            }

            const isReusableOpenLead = (saleRow: any) => {
                if (!saleRow) return false;
                if (saleRow.budget_id && saleRow.budget_id !== savedBudget.id) return false;
                if (['fechado', 'pos_venda', 'nao_fechou'].includes(saleRow.status)) return false;
                return true;
            };

            // 2. Se não encontrou e veio sale_id explícito (apenas se for lead aberto sem outro orçamento)
            if (!existingSale && savedBudget.sale_id) {
                const { data: bySaleId } = await supabase
                    .from('sales')
                    .select('id, status, closed_date, client_phone, client_email, product, budget_id')
                    .eq('id', savedBudget.sale_id)
                    .maybeSingle();
                if (isReusableOpenLead(bySaleId)) {
                    existingSale = bySaleId;
                }
            }

            // 3. Se ainda não encontrou, procurar apenas lead EM ABERTO do mesmo cliente (nunca sobrescrever venda já fechada ou de outro orçamento)
            if (!existingSale && savedBudget.client_name?.trim()) {
                const { data: byClientName } = await supabase
                    .from('sales')
                    .select('id, status, closed_date, client_phone, client_email, product, budget_id')
                    .ilike('client_name', savedBudget.client_name.trim())
                    .order('created_at', { ascending: false })
                    .limit(10);
                const openUnlinkedLead = (byClientName || []).find(isReusableOpenLead);
                if (openUnlinkedLead) {
                    existingSale = openUnlinkedLead;
                }
            }

            // Look up client phone and email from the clients table se não vier da venda
            let clientPhone = existingSale?.client_phone || "";
            let clientEmail = existingSale?.client_email || "";
            if (!clientPhone || !clientEmail) {
                try {
                    const { data: clientData } = await supabase
                        .from('clients')
                        .select('phone, email')
                        .ilike('name', savedBudget.client_name?.trim() || "")
                        .maybeSingle();
                    if (clientData) {
                        if (!clientPhone) clientPhone = clientData.phone || "";
                        if (!clientEmail) clientEmail = clientData.email || "";
                    }
                } catch (err) {
                    console.error("Error looking up client details for CRM sync:", err);
                }
            }

            // Mapear status
            let saleStatus: any = 'negociacao';
            if (savedBudget.status === 'aprovado') {
                saleStatus = 'fechado';
            } else if (savedBudget.status === 'rejeitado') {
                saleStatus = 'nao_fechou';
            } else if (savedBudget.status === 'em_elaboracao') {
                if (options?.forceReopen) {
                    saleStatus = 'negociacao';
                } else if (existingSale?.status === 'fechado' || existingSale?.status === 'pos_venda') {
                    saleStatus = existingSale.status; // Preserva status ganho, nunca regride
                } else if (existingSale?.status === 'prospecto' || existingSale?.status === 'contato' || existingSale?.status === 'visita') {
                    // Avança o lead para 'projeto' pois já há um orçamento elaborado
                    saleStatus = 'projeto';
                } else {
                    saleStatus = existingSale?.status || 'negociacao';
                }
            } else if (savedBudget.status === 'enviado') {
                if (existingSale?.status === 'fechado' || existingSale?.status === 'pos_venda') {
                    saleStatus = existingSale.status;
                } else {
                    saleStatus = 'negociacao';
                }
            }

            // Mapear data de fechamento (sempre no fuso horário local)
            let closedDate: string | null = null;
            if (saleStatus === 'fechado' || saleStatus === 'pos_venda') {
                closedDate = existingSale?.closed_date || getLocalDateISO();
            } else {
                closedDate = null;
            }

            const cleanProjectTitle = (savedBudget.project_name || "Marcenaria")
                .replace(/^(?:Orçamento:\s*)+/i, "")
                .trim() || "Marcenaria";

            const saleData: any = {
                client_name: savedBudget.client_name,
                product: `Orçamento: ${cleanProjectTitle}`,
                quantity: 1,
                unit_price: savedBudget.total_value,
                total_value: savedBudget.total_value,
                status: saleStatus,
                closed_date: closedDate,
                notes: savedBudget.notes || "",
                budget_id: savedBudget.id
            };

            if (clientPhone) saleData.client_phone = clientPhone;
            if (clientEmail) saleData.client_email = clientEmail;

            if (existingSale) {
                // Atualiza a venda existente no CRM sem duplicar
                const { error: updateError } = await supabase
                    .from('sales')
                    .update(saleData)
                    .eq('id', existingSale.id);
                if (updateError) {
                    console.error("Error updating existing sale from budget sync:", updateError);
                }
            } else {
                // Se o cliente realmente não existia no CRM, cria a venda
                saleData.contact_date = getLocalDateISO();
                const expectedDate = new Date();
                expectedDate.setDate(expectedDate.getDate() + 15);
                saleData.expected_close_date = getLocalDateISO(expectedDate);
                
                const { error: insertError } = await supabase
                    .from('sales')
                    .insert([saleData]);
                if (insertError) {
                    console.error("Error inserting sale from budget sync:", insertError);
                }
            }
            queryClient.invalidateQueries({ queryKey: ["sales"] });
        } catch (e) {
            console.error("Error syncing budget to CRM:", e);
        }
    };

    const updateMaterial = async (id: string, updates: Partial<Material>) => {
        const { error } = await supabase
            .from('budget_materials')
            .update(updates)
            .eq('id', id);

        if (error) {
            toast.error("Erro ao atualizar item");
            return false;
        } else {
            queryClient.invalidateQueries({ queryKey: ["materials"] });
            toast.success("Item atualizado");
            return true;
        }
    };

    const addMaterial = async (material: Omit<Material, "id">) => {
        const { data, error } = await supabase
            .from('budget_materials')
            .insert([material])
            .select()
            .single();

        if (error) {
            toast.error("Erro ao adicionar material: " + error.message);
            return null;
        } else {
            queryClient.invalidateQueries({ queryKey: ["materials"] });
            toast.success("Material adicionado com sucesso");
            return data;
        }
    };

    const permanentlyDeleteMaterial = async (
        material: Material,
        options?: { silent?: boolean }
    ): Promise<{ ok: boolean; meta: DeletedMaterialMeta }> => {
        // Atualização otimista instantânea (0ms) na interface
        queryClient.setQueryData<Material[]>(["materials"], (old = []) =>
            old.filter((m) => m.id !== material.id)
        );

        const { error } = await supabase
            .from('budget_materials')
            .delete()
            .eq('id', material.id);

        if (!error) {
            if (!options?.silent) {
                toast.success(`"${material.name}" excluído permanentemente`);
            }
            return {
                ok: true,
                meta: { unlinkedBudgetItemIds: [], usedFallbackHide: false },
            };
        }

        // Caso o item já tenha sido usado em orçamentos antigos (FK 23503), preserva o nome histórico e desvincula para permitir exclusão permanente
        if (error.code === '23503') {
            try {
                const { data: linkedItems } = await supabase
                    .from('budget_items')
                    .select('id, custom_description')
                    .eq('material_id', material.id);

                const unlinkedIds = (linkedItems || []).map((i: any) => i.id).filter(Boolean);
                const missingDescIds = (linkedItems || [])
                    .filter((i: any) => !i.custom_description)
                    .map((i: any) => i.id)
                    .filter(Boolean);

                if (missingDescIds.length > 0) {
                    await supabase
                        .from('budget_items')
                        .update({ custom_description: material.name })
                        .in('id', missingDescIds);
                }

                const { error: unlinkErr } = await supabase
                    .from('budget_items')
                    .update({ material_id: null })
                    .eq('material_id', material.id);

                if (!unlinkErr) {
                    const { error: retryErr } = await supabase
                        .from('budget_materials')
                        .delete()
                        .eq('id', material.id);

                    if (!retryErr) {
                        if (!options?.silent) {
                            toast.success(`"${material.name}" excluído permanentemente`);
                        }
                        return {
                            ok: true,
                            meta: { unlinkedBudgetItemIds: unlinkedIds, usedFallbackHide: false },
                        };
                    }
                }
            } catch (unlinkEx) {
                console.warn("Aviso ao desvincular material antigo:", unlinkEx);
            }
        }

        // Fallback definitivo (caso o banco bloqueie deleção física por constraint NOT NULL): oculta permanentemente na nuvem + local
        const currentHidden = readLocalDeletedMaterialIds();
        await persistDeletedMaterialIds([...currentHidden, material.id]);
        if (!options?.silent) {
            toast.success(`"${material.name}" removido permanentemente do catálogo`);
        }
        return {
            ok: true,
            meta: { unlinkedBudgetItemIds: [], usedFallbackHide: true },
        };
    };

    const restoreDeletedMaterial = async (
        material: Material,
        meta?: DeletedMaterialMeta
    ): Promise<boolean> => {
        // Remove da lista de ocultos permanentes, se estiver lá
        const currentHidden = readLocalDeletedMaterialIds();
        if (currentHidden.includes(material.id) || meta?.usedFallbackHide) {
            await persistDeletedMaterialIds(currentHidden.filter((id) => id !== material.id));
        }

        // Restaura instantaneamente (0ms) na interface
        queryClient.setQueryData<Material[]>(["materials"], (old = []) => {
            if (old.some((m) => m.id === material.id)) return old;
            return [...old, material];
        });

        if (!meta?.usedFallbackHide) {
            const payload: Record<string, any> = {
                id: material.id,
                name: material.name,
                category: material.category,
                unit: material.unit,
                unit_price: material.unit_price,
            };
            if (material.supplier !== undefined && material.supplier !== null) {
                payload.supplier = material.supplier;
            }

            const { error } = await supabase
                .from('budget_materials')
                .upsert([payload], { onConflict: 'id' });

            if (error) {
                const { supplier: _sup, ...withoutSupplier } = payload;
                const { error: retryErr } = await supabase
                    .from('budget_materials')
                    .upsert([withoutSupplier], { onConflict: 'id' });

                if (retryErr) {
                    console.error("Erro ao restaurar material no banco:", retryErr);
                    toast.error("Erro ao restaurar material: " + retryErr.message);
                    queryClient.invalidateQueries({ queryKey: ["materials"] });
                    return false;
                }
            }

            if (meta?.unlinkedBudgetItemIds && meta.unlinkedBudgetItemIds.length > 0) {
                await supabase
                    .from('budget_items')
                    .update({ material_id: material.id })
                    .in('id', meta.unlinkedBudgetItemIds);
            }
        }

        queryClient.invalidateQueries({ queryKey: ["materials"] });
        return true;
    };

    const deleteMaterial = async (id: string) => {
        const found = materials.find((m) => m.id === id);
        if (found) {
            const res = await permanentlyDeleteMaterial(found);
            return res.ok;
        }
        const { error } = await supabase
            .from('budget_materials')
            .delete()
            .eq('id', id);

        if (error) {
            const currentHidden = readLocalDeletedMaterialIds();
            await persistDeletedMaterialIds([...currentHidden, id]);
        }
        queryClient.invalidateQueries({ queryKey: ["materials"] });
        toast.success("Material excluído com sucesso");
        return true;
    };

    const deleteBudget = async (id: string) => {
        const { error: itemsError } = await supabase
            .from('budget_items')
            .delete()
            .eq('budget_id', id);

        if (itemsError) {
            toast.error("Erro ao excluir itens do orçamento");
            return false;
        }

        const { error: budgetError } = await supabase
            .from('budgets')
            .delete()
            .eq('id', id);

        if (budgetError) {
            toast.error("Erro ao excluir orçamento");
            return false;
        }

        queryClient.invalidateQueries({ queryKey: ["budgets"] });
        toast.success("Orçamento excluído com sucesso");
        return true;
    };

    const saveBudget = async (budget: Partial<Budget>, items: BudgetItem[]) => {
        try {
            let budgetData, budgetError;

            const budgetFields: any = {
                client_name: (budget.client_name || "").trim(),
                project_name: (budget.project_name || "").trim() || "Móveis Planejados",
                days_estimated: budget.days_estimated || 1,
                markup_factor: budget.markup_factor || 1,
                card_fee_percent: budget.card_fee_percent !== undefined ? budget.card_fee_percent : 18,
                total_cost: budget.total_cost || 0,
                total_value: budget.total_value || 0,
                notes: budget.notes || "",
                status: budget.status || 'em_elaboracao',
                production_priority: budget.production_priority,
                production_status: budget.production_status,
                priority_level: budget.priority_level,
                production_notes: budget.production_notes,
                production_date: budget.production_date
            };

            // Remove undefined fields to avoid overwriting with null if they weren't provided in a partial update
            Object.keys(budgetFields).forEach(key => budgetFields[key] === undefined && delete budgetFields[key]);

            if (budget.id) {
                const { data, error } = await supabase
                    .from('budgets')
                    .update(budgetFields)
                    .eq('id', budget.id)
                    .select()
                    .single();
                budgetData = data;
                budgetError = error;

                if (!budgetError) {
                    await supabase.from('budget_items').delete().eq('budget_id', budget.id);
                }
            } else {
                const { data, error } = await supabase
                    .from('budgets')
                    .insert([budgetFields])
                    .select()
                    .single();
                budgetData = data;
                budgetError = error;
            }

            if (budgetError) throw budgetError;
            if (!budgetData) throw new Error("Não foi possível obter os dados do orçamento salvo");

            const itemsWithId = items.map(item => ({
                material_id: item.material_id,
                quantity: item.quantity,
                unit_price_at_time: item.unit_price_at_time,
                total_price: item.total_price,
                custom_description: item.custom_description || null,
                budget_id: budgetData.id
            }));

            if (itemsWithId.length > 0) {
                const { error: itemsError } = await supabase
                    .from('budget_items')
                    .insert(itemsWithId);

                if (itemsError) throw itemsError;
            }

            toast.success(budget.id ? "Orçamento atualizado!" : "Orçamento salvo com sucesso!");
            
            // Sync to CRM
            await syncBudgetToSale({ ...budgetData, sale_id: budget.sale_id });

            await queryClient.invalidateQueries({ queryKey: ["budgets"] });
            queryClient.invalidateQueries({ queryKey: ["sales"] });
            return budgetData;
        } catch (error: any) {
            toast.error("Erro ao salvar orçamento: " + error.message);
            return null;
        }
    };

    const convertToWeeklyOrders = async (budget: any) => {
        try {
            // First update the budget status to approved
            const { error: updateError } = await supabase
                .from('budgets')
                .update({ status: 'aprovado' })
                .eq('id', budget.id);

            if (updateError) throw updateError;

            // Sync to CRM
            await syncBudgetToSale({ ...budget, status: 'aprovado' });

            // Use budget_items if mapped by Supabase query
            const itemsToConvert = budget.budget_items || budget.items || [];
            
            if (itemsToConvert.length === 0) {
                toast.info("Este orçamento não tem materiais para pedir.");
                queryClient.invalidateQueries({ queryKey: ["budgets"] });
                return true;
            }

            const weeklyOrders = itemsToConvert.map((item: any) => {
                // Handle different naming from supabase nesting
                const material = item.budget_materials || item.material;
                return {
                    product: material?.name || "Material não identificado",
                    quantity: item.quantity,
                    unit_price: item.unit_price_at_time,
                    total_value: item.total_price,
                    client: budget.client_name,
                    supplier: "A DEFINIR", // Always start as "A DEFINIR"
                    order_date: getLocalDateISO(),
                    status: 'pendente',
                    budget_id: budget.id // Link each order to the budget ID
                };
            });

            const { error: insertError } = await supabase
                .from('weekly_orders')
                .insert(weeklyOrders);

            if (insertError) throw insertError;

            toast.success("Orçamento aprovado e materiais enviados para Pedidos da Semana!");
            queryClient.invalidateQueries({ queryKey: ["budgets"] });
            queryClient.invalidateQueries({ queryKey: ["sales"] });
            return true;
        } catch (error: any) {
            console.error("Error converting to weekly orders:", error);
            toast.error("Erro ao converter para pedidos: " + error.message);
            return false;
        }
    };

    const cancelBudgetApproval = async (budget: Budget) => {
        try {
            // Revert budget status
            const { error: updateError } = await supabase
                .from('budgets')
                .update({ status: 'em_elaboracao' })
                .eq('id', budget.id);

            if (updateError) throw updateError;

            // Sync to CRM (reabre o lead e limpa closed_date caso a aprovação seja desfeita)
            await syncBudgetToSale({ ...budget, status: 'em_elaboracao' }, { forceReopen: true });

            // Remove all weekly_orders linked to this budget
            const { error: deleteError } = await supabase
                .from('weekly_orders')
                .delete()
                .eq('budget_id', budget.id);

            if (deleteError) throw deleteError;

            toast.success("Aprovação removida e materiais retirados da lista de compras!");
            queryClient.invalidateQueries({ queryKey: ["budgets"] });
            queryClient.invalidateQueries({ queryKey: ["sales"] });
            return true;
        } catch (error: any) {
            console.error("Error cancelling budget approval:", error);
            toast.error("Erro ao cancelar aprovação: " + error.message);
            return false;
        }
    };

    const updateProductionStatus = async (budgetId: string, status: string) => {
        const { error } = await supabase
            .from('budgets')
            .update({ production_status: status })
            .eq('id', budgetId);

        if (error) {
            toast.error("Erro ao atualizar status de produção");
            return false;
        }
        
        queryClient.invalidateQueries({ queryKey: ["budgets"] });
        toast.success("Status de produção atualizado!");
        return true;
    };

    const updateProductionPriority = async (budgetId: string, priority: number, level?: string) => {
        const updates: any = { production_priority: priority };
        if (level) updates.priority_level = level;

        const { error } = await supabase
            .from('budgets')
            .update(updates)
            .eq('id', budgetId);

        if (error) {
            toast.error("Erro ao atualizar prioridade");
            return false;
        }
        
        queryClient.invalidateQueries({ queryKey: ["budgets"] });
        return true;
    };

    return {
        materials,
        budgets,
        loading,
        updateMaterial,
        addMaterial,
        deleteMaterial,
        permanentlyDeleteMaterial,
        restoreDeletedMaterial,
        deleteBudget,
        saveBudget,
        convertToWeeklyOrders,
        cancelBudgetApproval,
        updateProductionStatus,
        updateProductionPriority,
        syncBudgetToSale,
        refreshMaterials: fetchMaterials,
        refreshBudgets: fetchBudgets
    };
}
