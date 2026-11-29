import { useState, useMemo } from "react";
import { ServiceOrder, ServiceStatus, DEFAULT_OS_STAGES, OS_STAGE_COLORS, OSStageConfig } from "@/types/serviceOrder";
import { Card, CardContent } from "@/components/ui/card";
import { Phone, Calendar, ClipboardList, MessageSquare, Camera, Ruler, MapPin, Navigation, Trash2, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { WhatsAppQuickDialog } from "./WhatsAppQuickDialog";

interface OSKanbanBoardProps {
  orders: ServiceOrder[];
  onStatusChange: (id: string, status: ServiceStatus) => void;
  onEdit: (order: ServiceOrder) => void;
  onDelete?: (id: string) => void;
  onNotify?: (order: ServiceOrder) => void;
  onOpenGallery?: (order: ServiceOrder) => void;
  isAdmin?: boolean;
  stages?: OSStageConfig[];
  getStageBorderClass?: (status: ServiceStatus, orderId?: string) => string;
  getStageBgClass?: (status: ServiceStatus, orderId?: string) => string;
  getCustomStagesCount?: (orderId: string) => number;
  onManageOrderStages?: (order: ServiceOrder) => void;
}

const OSKanbanBoard = ({
  orders,
  onStatusChange,
  onEdit,
  onDelete,
  onNotify,
  onOpenGallery,
  isAdmin = true,
  stages,
  getStageBorderClass,
  getStageBgClass,
  getCustomStagesCount,
  onManageOrderStages,
}: OSKanbanBoardProps) => {
  const [whatsAppOrder, setWhatsAppOrder] = useState<ServiceOrder | null>(null);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);

  const activeStages = useMemo(() => {
    const base: OSStageConfig[] = stages && stages.length > 0 ? [...stages] : [...DEFAULT_OS_STAGES];
    for (const order of orders) {
      if (!order.status) continue;
      const exists = base.some((s) => s.name.toLowerCase() === order.status.toLowerCase());
      if (!exists) {
        const finishedIdx = base.findIndex((s) => s.name === "Entregue e Finalizado");
        const insertPos = finishedIdx !== -1 ? finishedIdx : base.length;
        base.splice(insertPos, 0, { name: order.status, color: "violet", isDefault: false });
      }
    }
    return base;
  }, [stages, orders]);

  const resolveBorderClass = (stage: OSStageConfig) => {
    if (getStageBorderClass) return getStageBorderClass(stage.name);
    return OS_STAGE_COLORS[stage.color]?.borderTop || "border-t-teal-500";
  };

  const resolveDotClass = (stage: OSStageConfig) => {
    if (getStageBgClass) return getStageBgClass(stage.name);
    return OS_STAGE_COLORS[stage.color]?.bg || "bg-teal-500";
  };

  const handleDragStart = (e: React.DragEvent, orderId: string) => {
    e.dataTransfer.setData("orderId", orderId);
  };

  const handleDrop = (e: React.DragEvent, status: ServiceStatus) => {
    e.preventDefault();
    const orderId = e.dataTransfer.getData("orderId");
    if (orderId) {
      onStatusChange(orderId, status);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
  };

  return (
    <div className="flex gap-4 overflow-x-auto pb-4 animate-fade-in custom-scrollbar">
      {activeStages.map((stage) => {
        const status = stage.name;
        const columnOrders = orders.filter((o) => (o.status || "").toLowerCase() === status.toLowerCase());
        const totalValue = columnOrders.reduce(
          (sum, o) => sum + (o.amount || 0),
          0
        );

        return (
          <div
            key={status}
            className={cn(
              "flex-shrink-0 w-72 bg-white/5 backdrop-blur-xl rounded-[2rem] border border-white/10 border-t-4 flex flex-col h-[calc(100vh-320px)] shadow-2xl relative overflow-hidden group/column",
              resolveBorderClass(stage)
            )}
            onDrop={(e) => handleDrop(e, status)}
            onDragOver={handleDragOver}
          >
            <div className="absolute inset-0 bg-gradient-to-b from-white/[0.02] to-transparent pointer-events-none" />
            
            <div className="p-4 border-b border-white/5 relative z-10">
              <div className="flex items-center gap-2 mb-2">
                <div className={cn("w-2.5 h-2.5 rounded-full shadow-[0_0_10px_rgba(255,255,255,0.5)] shrink-0", resolveDotClass(stage))} />
                <h3 className="text-[10px] font-black uppercase tracking-widest text-white/90 truncate max-w-[140px]" title={status}>
                  {status}
                </h3>
                {!stage.isDefault && (
                  <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/20 text-primary border border-primary/30 shrink-0">
                    Extra
                  </span>
                )}
                <span className="ml-auto text-[10px] bg-white/10 text-white/60 rounded-full px-2.5 py-0.5 font-black shrink-0">
                  {columnOrders.length}
                </span>
              </div>
              {isAdmin && (
                <div className="flex justify-between items-end">
                  <p className="text-sm font-black text-white tracking-tighter shimmer-gold">
                    {formatCurrency(totalValue)}
                  </p>
                  <p className="text-[8px] font-bold text-white/30 uppercase tracking-tighter">Total OS</p>
                </div>
              )}
            </div>

            <div className="p-3 space-y-3 overflow-y-auto custom-scrollbar flex-1 relative z-10">
              {columnOrders.map((order) => {
                const isUrgent = order.priorityLevel === 'urgente';
                const isHigh = order.priorityLevel === 'alta';

                return (
                  <Card
                    key={order.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, order.id)}
                    onClick={() => onEdit(order)}
                    className={cn(
                      "cursor-grab active:cursor-grabbing hover:shadow-2xl transition-all duration-300 shadow-lg relative overflow-hidden group spotlight-card border-beam-card rounded-2xl border-white/5 bg-white/[0.03] backdrop-blur-md",
                      isUrgent ? 'border-rose-500/50 bg-rose-500/5 shadow-[0_0_15px_rgba(244,63,94,0.05)]' : 
                      isHigh ? 'border-amber-500/30 bg-amber-500/5' : ''
                    )}
                  >
                    <CardContent className="p-4 relative z-10 space-y-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[8px] font-black text-muted-foreground uppercase opacity-70">
                            {order.ticketNumber}
                          </span>
                          {order.priorityLevel && order.priorityLevel !== 'normal' && (
                            <span className={cn(
                              "text-[8px] font-black uppercase px-1.5 py-0.5 rounded",
                              order.priorityLevel === 'urgente' ? "bg-rose-500 text-white" :
                              order.priorityLevel === 'alta' ? "bg-amber-500 text-black" :
                              "bg-slate-600 text-white"
                            )}>
                              {order.priorityLevel}
                            </span>
                          )}
                        </div>
                        <p className="font-black text-sm tracking-tight text-white group-hover:text-primary transition-colors truncate uppercase">
                          {order.client}
                        </p>
                        <p className="text-[9px] text-white/40 font-bold uppercase tracking-widest truncate">
                          {order.action}
                        </p>
                      </div>

                      {order.clientAddress && (
                        <div className="flex items-center justify-between gap-1 text-[9px] bg-white/5 p-1.5 rounded-lg border border-white/5">
                          <div className="flex items-center gap-1 text-white/60 truncate min-w-0" title={`${order.clientAddress}${order.clientCity ? ` - ${order.clientCity}` : ''}`}>
                            <MapPin size={10} className="text-primary flex-shrink-0" />
                            <span className="truncate">{order.clientAddress}{order.clientCity ? ` - ${order.clientCity}` : ''}</span>
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <a
                              href={`https://waze.com/ul?q=${encodeURIComponent(order.clientAddress + (order.clientCity ? `, ${order.clientCity}` : ''))}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-400 border border-sky-500/30 text-[8px] font-black uppercase tracking-wider flex items-center gap-0.5 hover:scale-105 active:scale-95 transition-all"
                              title="Traçar rota no Waze"
                            >
                              <Navigation size={8} />
                              Waze
                            </a>
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.clientAddress + (order.clientCity ? `, ${order.clientCity}` : ''))}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/30 text-[8px] font-black uppercase tracking-wider flex items-center gap-0.5 hover:scale-105 active:scale-95 transition-all"
                              title="Traçar rota no Google Maps"
                            >
                              <MapPin size={8} />
                              Maps
                            </a>
                          </div>
                        </div>
                      )}

                      <div className="flex justify-between items-center text-[10px] text-white/60">
                        <div className="flex items-center gap-1">
                          <Calendar size={12} className="text-white/30" />
                          <span>
                            {new Date(order.forecastDate).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                          </span>
                        </div>
                        {isAdmin && order.amount && (
                          <span className="font-black text-primary">
                            {formatCurrency(order.amount)}
                          </span>
                        )}
                      </div>

                      {/* Radar de Margem no Card do Kanban */}
                      {isAdmin && (order.spentCost !== undefined && order.spentCost > 0) && (
                        <div className="flex items-center justify-between pt-1 border-t border-white/5 text-[9px]">
                          <span className="text-white/40 font-bold uppercase tracking-wider">Custo Materiais:</span>
                          <span className={cn(
                            "px-1.5 py-0.5 rounded font-black tracking-tight flex items-center gap-1",
                            order.marginStatus === 'danger' ? "bg-rose-500/30 text-rose-300 border border-rose-500/40 animate-pulse" :
                            order.marginStatus === 'warning' ? "bg-amber-500/20 text-amber-300 border border-amber-500/30" :
                            "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          )}>
                            {order.marginStatus === 'danger' && '⚠️ '}
                            {formatCurrency(order.spentCost)} ({order.costRatio || 0}%)
                          </span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-white/5 flex-wrap">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenGallery) onOpenGallery(order);
                            }}
                            className={cn(
                              "p-1.5 rounded-lg border transition-all flex items-center gap-1 text-[9px] font-black",
                              (order.attachments?.length || 0) > 0
                                ? "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
                                : "bg-white/5 hover:bg-white/10 text-white/50 border-white/5"
                            )}
                            title="Abrir Galeria Visual e Medidas do Local"
                          >
                            <Camera className="h-3 w-3 text-amber-400" />
                            <span>{(order.attachments?.length || 0) > 0 ? `${order.attachments?.length}` : '+ Fotos'}</span>
                          </button>

                          {onManageOrderStages && (() => {
                            const extraCount = getCustomStagesCount ? getCustomStagesCount(order.id) : 0;
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onManageOrderStages(order);
                                }}
                                className={cn(
                                  "p-1.5 rounded-lg border transition-all flex items-center gap-1 text-[9px] font-black",
                                  extraCount > 0
                                    ? "bg-primary/15 hover:bg-primary/25 text-primary border-primary/40"
                                    : "bg-white/5 hover:bg-primary/15 text-white/60 hover:text-primary border-white/10"
                                )}
                                title={`Adicionar ou gerenciar etapas exclusivas de ${order.client}`}
                              >
                                <Layers className="h-3 w-3" />
                                <span>{extraCount > 0 ? `+${extraCount} etapa${extraCount > 1 ? 's' : ''}` : '+ Etapa'}</span>
                              </button>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onNotify) {
                                onNotify(order);
                              } else {
                                setWhatsAppOrder(order);
                                setIsWhatsAppOpen(true);
                              }
                            }}
                            className="p-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 transition-all flex items-center gap-1 text-[9px] font-black"
                            title={order.clientPhone ? `Enviar Link do Portal do Cliente para ${order.clientPhone}` : "Cadastrar celular e enviar Link do Portal no WhatsApp"}
                          >
                            <MessageSquare className="h-3 w-3" />
                            <span>{order.clientPhone ? "Portal" : "+ Celular"}</span>
                          </button>
                          {onDelete && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDelete(order.id);
                              }}
                              className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-600 text-rose-400 hover:text-white border border-rose-500/30 transition-all flex items-center justify-center"
                              title="Apagar Ordem de Serviço"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
              {columnOrders.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center opacity-20 py-8 text-center">
                  <ClipboardList size={24} className="mb-1" />
                  <p className="text-[8px] font-bold uppercase tracking-widest">Sem OS nesta etapa</p>
                </div>
              )}
            </div>
          </div>
        );
      })}

      <WhatsAppQuickDialog
        open={isWhatsAppOpen}
        onOpenChange={setIsWhatsAppOpen}
        clientName={whatsAppOrder?.client || ""}
        clientPhone={whatsAppOrder?.clientPhone || ""}
        projectName={whatsAppOrder?.action || "Móveis Planejados"}
        totalValue={whatsAppOrder?.amount || 0}
        deliveryDate={whatsAppOrder?.forecastDate ? new Date(whatsAppOrder.forecastDate).toLocaleDateString('pt-BR') : ""}
        context={whatsAppOrder?.status === "Instalação" ? "installation" : "factory_status"}
      />
    </div>
  );
};

export default OSKanbanBoard;
