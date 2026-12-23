import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Sale, STATUS_LABELS, SaleStatus, LeadTemperature, TEMPERATURE_LABELS } from "@/types/sale";
import { formatCurrency, calculateLeadScore, formatDate } from "@/lib/salesUtils";
import { Card, CardContent } from "@/components/ui/card";
import { Phone, Flame, Clock, Plus, Target, MessageSquare, Calculator } from "lucide-react";
import { differenceInDays } from "date-fns";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { WhatsAppQuickDialog } from "./WhatsAppQuickDialog";
import { SaleClosedWorkflowDialog } from "./SaleClosedWorkflowDialog";

interface KanbanBoardProps {
  sales: Sale[];
  onStatusChange: (id: string, status: SaleStatus) => void;
  onEdit: (sale: Sale) => void;
  onAddQuickSale: (status: SaleStatus, clientName: string, product: string, totalValue: number) => Promise<void>;
}

const columnColors: Record<SaleStatus, string> = {
  prospecto: "border-t-kanban-prospecto",
  contato: "border-t-kanban-contato",
  visita: "border-t-kanban-visita",
  projeto: "border-t-kanban-projeto",
  negociacao: "border-t-kanban-negociacao",
  fechado: "border-t-kanban-fechado",
  nao_fechou: "border-t-kanban-nao_fechou",
  congelado: "border-t-kanban-congelado",
  pos_venda: "border-t-kanban-pos_venda",
};

const dotColors: Record<SaleStatus, string> = {
  prospecto: "bg-kanban-prospecto",
  contato: "bg-kanban-contato",
  visita: "bg-kanban-visita",
  projeto: "bg-kanban-projeto",
  negociacao: "bg-kanban-negociacao",
  fechado: "bg-kanban-fechado",
  nao_fechou: "bg-kanban-nao_fechou",
  congelado: "bg-kanban-congelado",
  pos_venda: "bg-kanban-pos_venda",
};

const temperatureBadgeStyles: Record<LeadTemperature, string> = {
  quente: "bg-rose-500/20 text-rose-400 border-rose-500/30",
  morno: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  frio: "bg-sky-500/20 text-sky-400 border-sky-500/30",
};

// Cores de borda e brilho do cartão baseado na temperatura do lead
const temperatureCardStyles: Record<LeadTemperature, string> = {
  quente: "border-rose-500/40 bg-rose-500/[0.03] shadow-[0_0_15px_rgba(244,63,94,0.08)] hover:border-rose-500/60 transition-all",
  morno: "border-amber-500/30 bg-amber-500/[0.02] shadow-[0_0_15px_rgba(245,158,11,0.04)] hover:border-amber-500/50 transition-all",
  frio: "border-white/5 bg-white/[0.01] hover:border-white/20 transition-all",
};

const statusOrder: SaleStatus[] = [
  "prospecto",
  "contato",
  "visita",
  "projeto",
  "negociacao",
  "fechado",
  "pos_venda",
  "nao_fechou",
  "congelado",
];

const KanbanBoard = ({ sales, onStatusChange, onEdit, onAddQuickSale }: KanbanBoardProps) => {
  const navigate = useNavigate();
  const [draggedOverColumn, setDraggedOverColumn] = useState<SaleStatus | null>(null);
  const [workflowSale, setWorkflowSale] = useState<Sale | null>(null);
  const [isWorkflowOpen, setIsWorkflowOpen] = useState(false);
  const [whatsAppSale, setWhatsAppSale] = useState<Sale | null>(null);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);

  const handleDragStart = (e: React.DragEvent, saleId: string) => {
    e.dataTransfer.setData("saleId", saleId);
  };

  const handleDrop = (e: React.DragEvent, status: SaleStatus) => {
    e.preventDefault();
    setDraggedOverColumn(null);
    const saleId = e.dataTransfer.getData("saleId");
    if (saleId) {
      onStatusChange(saleId, status);
      if (status === "fechado") {
        const found = (sales || []).find((s) => s.id === saleId);
        if (found) {
          setWorkflowSale(found);
          setIsWorkflowOpen(true);
        }
      }
    }
  };

  const handleDragOver = (e: React.DragEvent, status: SaleStatus) => {
    e.preventDefault();
    setDraggedOverColumn(status);
  };

  const handleDragLeave = () => {
    setDraggedOverColumn(null);
  };

  const isHotLead = (sale: Sale) => {
    try {
      if (!sale || !sale.status) return false;
      if (['fechado', 'nao_fechou', 'congelado'].includes(sale.status)) return false;
      if (!sale.expectedCloseDate) return false;

      const expectedDate = new Date(sale.expectedCloseDate);
      if (isNaN(expectedDate.getTime())) return false;

      const today = new Date();
      const diffTime = expectedDate.getTime() - today.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      return diffDays <= 7;
    } catch (e) {
      return false;
    }
  };

  const getDaysWithoutContact = (sale: Sale) => {
    try {
      if (!sale || !sale.status) return 0;
      if (['fechado', 'nao_fechou'].includes(sale.status)) return 0;
      if (!sale.contactDate) return 0;

      const contact = new Date(sale.contactDate);
      if (isNaN(contact.getTime())) return 0;

      const diff = differenceInDays(new Date(), contact);
      return isNaN(diff) ? 0 : diff;
    } catch (e) {
      return 0;
    }
  };

  const overallTotalValue = sales.reduce((acc, s) => acc + (s.totalValue || 0), 0) || 1;

  return (
    <div className="flex gap-4 overflow-x-auto webkit-overflow-scrolling-touch max-w-full pb-4 animate-fade-in">
      {statusOrder.map((status) => {
        const columnSales = sales.filter((s) => s.status === status);
        const totalValue = columnSales.reduce(
          (sum, s) => sum + s.totalValue,
          0
        );
        const columnSharePercent = Math.min(100, Math.round((totalValue / overallTotalValue) * 100));

        return (
          <div
            key={status}
            className={cn(
              "flex-shrink-0 w-76 sm:w-80 executive-card border-metallic rounded-3xl border-t-2 flex flex-col h-[calc(100vh-270px)] shadow-2xl relative overflow-hidden group/column transition-all duration-300",
              columnColors[status],
              draggedOverColumn === status ? "border-primary/70 bg-primary/[0.04] scale-[1.01]" : ""
            )}
            onDrop={(e) => handleDrop(e, status)}
            onDragOver={(e) => handleDragOver(e, status)}
            onDragLeave={handleDragLeave}
          >
            <div className="absolute inset-0 bg-gradient-to-b from-white/[0.02] to-transparent pointer-events-none" />
            
            {/* Sticky Glass Column Header with Pipeline Share Meter */}
            <div className="p-4 border-b border-white/[0.06] bg-black/30 backdrop-blur-xl relative z-10 space-y-2.5">
              <div className="flex items-center gap-2">
                <div className={cn("w-2 h-2 rounded-full shadow-[0_0_10px_currentColor]", dotColors[status])} />
                <h3 className="text-[11px] font-display font-bold uppercase tracking-wider text-white/95 truncate">
                  {STATUS_LABELS[status]}
                </h3>
                <span className="ml-auto text-[10px] font-mono bg-white/[0.06] border border-white/10 text-white/80 rounded-md px-2 py-0.5 font-bold">
                  {columnSales.length}
                </span>
              </div>

              <div className="flex justify-between items-baseline">
                <p className="text-lg font-mono font-black text-white tracking-tight tabular-nums shimmer-gold">
                  {formatCurrency(totalValue)}
                </p>
                <span className="text-[9px] font-mono font-semibold text-white/40 uppercase">
                  {columnSharePercent}% do funil
                </span>
              </div>

              <div className="w-full h-1 bg-white/[0.05] rounded-full overflow-hidden">
                <div
                  className={cn("h-full rounded-full transition-all duration-700", dotColors[status])}
                  style={{ width: `${Math.max(columnSales.length > 0 ? 6 : 0, columnSharePercent)}%` }}
                />
              </div>
            </div>

            <div className="p-3 space-y-3 overflow-y-auto custom-scrollbar flex-1 relative z-10">
              {columnSales.map((sale) => {
                const hot = isHotLead(sale);
                const lostDays = getDaysWithoutContact(sale);
                const isPendingProposal = sale.status && ['visita', 'projeto', 'negociacao'].includes(sale.status);
                const isFreezing = isPendingProposal && lostDays >= 6;
                const isFollowUp = isPendingProposal && lostDays >= 3 && lostDays < 6;
                const showWarning = lostDays >= 15 && sale.status && !['fechado', 'nao_fechou', 'congelado'].includes(sale.status);
                const score = calculateLeadScore(sale);
                const initials = (sale.clientName || "CL")
                  .split(" ")
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase())
                  .join("");

                return (
                  <Card
                    key={sale.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, sale.id)}
                    onClick={() => onEdit(sale)}
                    className={cn(
                      "cursor-grab active:cursor-grabbing hover:shadow-2xl transition-all duration-300 shadow-lg relative overflow-hidden group rounded-2xl backdrop-blur-xl border",
                      temperatureCardStyles[sale.temperature || "morno"]
                    )}
                  >
                    {hot && (
                      <div className="absolute top-0 right-0 p-1.5 bg-gradient-to-br from-orange-400 to-rose-600 text-white rounded-bl-xl shadow-lg z-20">
                        <Flame size={12} className="animate-pulse" />
                      </div>
                    )}
                    <CardContent className="p-3.5 relative z-10 space-y-3">
                      {isFreezing ? (
                        <div className="flex items-center gap-1.5 text-rose-400 bg-rose-500/10 px-2.5 py-0.5 rounded-md w-fit border border-rose-500/30 backdrop-blur-sm animate-pulse">
                          <Clock size={11} className="text-rose-400" />
                          <span className="text-[9px] font-mono uppercase font-bold tracking-wider">
                            {lostDays}D S/ RETORNO • ESFRIANDO
                          </span>
                        </div>
                      ) : isFollowUp ? (
                        <div className="flex items-center gap-1.5 text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded-md w-fit border border-amber-500/30 backdrop-blur-sm">
                          <Clock size={11} className="text-amber-400" />
                          <span className="text-[9px] font-mono uppercase font-bold tracking-wider">
                            {lostDays}D • FOLLOW-UP
                          </span>
                        </div>
                      ) : showWarning ? (
                        <div className="flex items-center gap-1.5 text-rose-400 bg-rose-500/10 px-2.5 py-0.5 rounded-md w-fit border border-rose-500/20 backdrop-blur-sm">
                          <Clock size={11} className="animate-pulse" />
                          <span className="text-[9px] font-mono uppercase font-bold tracking-wider">
                            {lostDays} DIAS EM HIATO
                          </span>
                        </div>
                      ) : null}
                      
                      <div className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center text-[10px] font-mono font-bold text-primary shrink-0 group-hover:border-primary/40 group-hover:bg-primary/15 transition-colors">
                          {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-display font-bold text-xs tracking-tight text-white group-hover:text-primary transition-colors truncate pr-3 uppercase">
                            {sale.clientName || 'CLIENTE S/ NOME'}
                          </p>
                          <p className="text-[10px] text-white/45 font-medium truncate mt-0.5">
                            {sale.product} {sale.quantity > 1 && `[×${sale.quantity}]`}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {(sale.status === "fechado" || sale.status === "pos_venda") && (sale.closedDate || sale.contactDate) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[8px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            ✓ Fechado: {formatDate(sale.closedDate || sale.contactDate)}
                          </span>
                        )}
                        {sale.budget_id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/admin/orcamento?client=${encodeURIComponent(sale.clientName)}&budgetId=${sale.budget_id}`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[8px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 transition-all cursor-pointer"
                            title="Abrir Orçamento Ativo deste Lead"
                          >
                            <Calculator className="h-2.5 w-2.5" />
                            Orçamento Ativo
                          </button>
                        )}
                        {sale.temperature && (
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[8px] font-mono font-bold uppercase tracking-wider border ${temperatureBadgeStyles[sale.temperature]}`}>
                            {TEMPERATURE_LABELS[sale.temperature]}
                          </span>
                        )}
                        <span className={cn(
                          "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[8px] font-mono font-bold uppercase tracking-wider border ml-auto",
                          score >= 70 ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" :
                          score >= 40 ? "bg-amber-500/15 text-amber-400 border-amber-500/30" :
                          "bg-rose-500/15 text-rose-400 border-rose-500/30"
                        )}>
                          <Target size={9} />
                          <span>{score}%</span>
                        </span>
                      </div>

                      {/* Micro Probability Bar */}
                      <div className="w-full h-1 bg-white/[0.04] rounded-full overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-500",
                            score >= 70 ? "bg-emerald-400" : score >= 40 ? "bg-amber-400" : "bg-rose-400"
                          )}
                          style={{ width: `${score}%` }}
                        />
                      </div>

                      <div className="flex items-end justify-between gap-2 pt-1 border-t border-white/[0.05]">
                        <div>
                          <p className="text-[8px] font-mono font-semibold text-white/35 uppercase tracking-wider leading-none mb-0.5">Proposta</p>
                          <p className="text-sm font-mono font-black text-primary tracking-tight tabular-nums">
                            {formatCurrency(sale.totalValue || 0)}
                          </p>
                        </div>
                        
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/admin/orcamento?client=${encodeURIComponent(sale.clientName)}&saleId=${sale.id}&phone=${encodeURIComponent(sale.clientPhone || '')}&project=${encodeURIComponent(sale.product || '')}&new=true`);
                            }}
                            className="px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/20 transition-all hover:scale-105 active:scale-95 flex items-center gap-1"
                            title="Criar / Abrir Orçamento no Sistema"
                          >
                            <Calculator className="h-3 w-3" />
                            <span className="text-[8px] font-mono font-bold uppercase hidden sm:inline">Orçar</span>
                          </button>

                          {sale.clientPhone && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setWhatsAppSale(sale);
                                setIsWhatsAppOpen(true);
                              }}
                              className="p-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 transition-all hover:scale-105 active:scale-95"
                              title="Enviar WhatsApp"
                            >
                              <MessageSquare className="h-3 w-3" />
                            </button>
                          )}
                          <div className="flex items-center gap-1 bg-white/[0.04] px-1.5 py-1 rounded-lg border border-white/[0.06] opacity-70 group-hover:opacity-100 transition-opacity">
                            <Phone className="h-2.5 w-2.5 text-white/40" />
                            <span className="text-[9px] font-mono font-semibold text-white/70">
                              {sale.clientPhone ? sale.clientPhone.split(' ').pop() : '---'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {/* Rodapé da Coluna com Adição Rápida */}
            <div className="p-3 border-t border-white/[0.06] relative z-10 bg-black/20">
              <ColumnQuickAdd
                status={status}
                onAdd={(name, product, val) => onAddQuickSale(status, name, product, val)}
              />
            </div>
          </div>
        );
      })}

      {/* Modal de Integração Automática de Venda Fechada */}
      {workflowSale && (
        <SaleClosedWorkflowDialog
          open={isWorkflowOpen}
          onOpenChange={setIsWorkflowOpen}
          sale={workflowSale}
        />
      )}

      {/* Modal de Envio Rápido via WhatsApp */}
      {whatsAppSale && (
        <WhatsAppQuickDialog
          open={isWhatsAppOpen}
          onOpenChange={setIsWhatsAppOpen}
          clientName={whatsAppSale.clientName}
          clientPhone={whatsAppSale.clientPhone}
          projectName={whatsAppSale.product}
          totalValue={whatsAppSale.totalValue}
          context={
            whatsAppSale.status === "visita" 
              ? "measurement" 
              : whatsAppSale.status === "projeto" || whatsAppSale.status === "negociacao" || whatsAppSale.budget_id 
                ? "follow_up" 
                : whatsAppSale.status === "fechado" 
                  ? "closed" 
                  : "general"
          }
        />
      )}
    </div>
  );
};

// Componente auxiliar para a adição rápida de leads
interface ColumnQuickAddProps {
  status: SaleStatus;
  onAdd: (clientName: string, product: string, totalValue: number) => Promise<void>;
}

const ColumnQuickAdd = ({ status, onAdd }: ColumnQuickAddProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState("");
  const [product, setProduct] = useState("");
  const [value, setValue] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSubmitting) return;

    setIsSubmitting(true);
    try {
      await onAdd(name.trim(), product.trim(), parseFloat(value) || 0);
      setName("");
      setProduct("");
      setValue("");
      setIsOpen(false);
    } catch (err) {
      console.error("Error adding lead in column:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="w-full py-2 px-4 flex items-center justify-center gap-2 border border-dashed border-white/10 hover:border-primary/45 rounded-xl bg-white/[0.01] hover:bg-primary/5 text-[9px] font-black text-white/40 hover:text-primary uppercase tracking-[0.2em] transition-all duration-300"
      >
        <Plus className="h-3 w-3" />
        Adicionar Lead
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="p-3 bg-black/30 border border-white/5 rounded-2xl flex flex-col gap-2.5 animate-in fade-in duration-300">
      <Input
        placeholder="Nome do cliente..."
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="bg-black/40 border-white/10 h-8 text-xs font-bold text-white placeholder:text-white/20 focus-visible:ring-primary/40 rounded-lg"
        required
        autoFocus
      />
      <Input
        placeholder="Móvel/Serviço..."
        value={product}
        onChange={(e) => setProduct(e.target.value)}
        className="bg-black/40 border-white/10 h-8 text-xs font-bold text-white placeholder:text-white/20 focus-visible:ring-primary/40 rounded-lg"
      />
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[9px] font-black text-white/30 font-mono">R$</span>
        <Input
          type="number"
          placeholder="Valor..."
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="bg-black/40 border-white/10 h-8 text-xs font-bold pl-8 text-white placeholder:text-white/20 focus-visible:ring-primary/40 rounded-lg [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setIsOpen(false)}
          className="flex-1 text-[9px] font-black uppercase text-white/40 hover:text-white/80 h-7 rounded-lg hover:bg-white/5"
          disabled={isSubmitting}
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          size="sm"
          className="flex-1 text-[9px] font-black uppercase bg-primary hover:bg-primary/90 text-black h-7 rounded-lg"
          disabled={!name.trim() || isSubmitting}
        >
          {isSubmitting ? "Salvando..." : "Salvar"}
        </Button>
      </div>
    </form>
  );
};

export default KanbanBoard;
