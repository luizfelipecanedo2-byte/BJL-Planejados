import { useState, useEffect } from "react";
import { Check, ChevronsUpDown, File, Upload, X, ExternalLink, Loader2, Clipboard, MessageSquare, Clock, Trash2, Plus, CheckSquare, Camera, Ruler, Maximize2, ImageIcon, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { Client } from "@/types/client";
import { ServiceOrder, ServiceType, ServiceStatus, OS_STAGE_COLORS, CUSTOM_STAGE_COLOR_OPTIONS, OSStageConfig, OSStageColorKey, parseOSAttachment, serializeOSAttachment, OSAttachmentItem } from "@/types/serviceOrder";
import { buildOrderedOSStages } from "@/hooks/useOSStages";
import { readLocalOSPhonesMap, resolvePhoneFromMap, saveOSClientPhone } from "@/lib/clientPortalUtils";
import { toast } from "sonner";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

interface ServiceOrderFormDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (order: Omit<ServiceOrder, "id">) => void;
    onUpdate?: (id: string, updates: Partial<ServiceOrder>) => void;
    editingOrder?: ServiceOrder | null;
    isAdmin?: boolean;
    orderCustomStages?: OSStageConfig[];
    onAddStageForOrder?: (
        orderId: string,
        name: string,
        color: OSStageColorKey,
        insertAfter?: string,
        currentStatus?: ServiceStatus
    ) => Promise<string | null>;
    onRemoveStageForOrder?: (orderId: string, name: string) => Promise<boolean>;
}

const ServiceOrderFormDialog = ({
    open,
    onOpenChange,
    onSubmit,
    onUpdate,
    editingOrder,
    isAdmin = true,
    orderCustomStages,
    onAddStageForOrder,
    onRemoveStageForOrder,
}: ServiceOrderFormDialogProps) => {
    const [form, setForm] = useState({
        ticketNumber: "",
        client: "",
        clientId: "",
        clientPhone: "",
        type: "Fabricação" as ServiceType,
        action: "",
        status: "Plano de corte" as ServiceStatus,
        openDate: new Date().toISOString().split("T")[0],
        forecastDate: "",
        completionDate: "",
        notes: "",
        attachments: [] as string[],
        amount: 0,
        daysEstimated: 1,
        laborLogs: [] as any[],
        tasks: [] as any[],
    });
    const [isUploading, setIsUploading] = useState(false);

    const [clients, setClients] = useState<Client[]>([]);
    const [openClientSelect, setOpenClientSelect] = useState(false);
    const [profiles, setProfiles] = useState<any[]>([]);
    const [draftCustomStages, setDraftCustomStages] = useState<OSStageConfig[]>([]);
    const [showInlineNewStage, setShowInlineNewStage] = useState(false);
    const [inlineStageName, setInlineStageName] = useState("");
    const [inlineStageColor, setInlineStageColor] = useState<OSStageColorKey>("teal");
    const [inlineStageAfter, setInlineStageAfter] = useState<string>("Pronto para entrega");
    const [selectAfterCreate, setSelectAfterCreate] = useState(true);
    const [isCreatingStage, setIsCreatingStage] = useState(false);

    useEffect(() => {
        if (editingOrder && orderCustomStages) {
            setDraftCustomStages(orderCustomStages);
        }
    }, [editingOrder, orderCustomStages]);

    const availableStages: OSStageConfig[] = buildOrderedOSStages(
        draftCustomStages,
        form.status ? [form.status] : []
    );

    const handleCreateInlineStage = async () => {
        const trimmed = inlineStageName.trim();
        if (!trimmed || isCreatingStage) return;

        if (editingOrder && onAddStageForOrder) {
            setIsCreatingStage(true);
            try {
                const created = await onAddStageForOrder(
                    editingOrder.id,
                    trimmed,
                    inlineStageColor,
                    inlineStageAfter,
                    form.status
                );
                if (created) {
                    setDraftCustomStages((prev) =>
                        prev.some((s) => s.name.toLowerCase() === created.toLowerCase())
                            ? prev
                            : [
                                  ...prev,
                                  {
                                      name: created,
                                      color: inlineStageColor,
                                      isDefault: false,
                                      insertAfter: inlineStageAfter,
                                  },
                              ]
                    );
                    if (selectAfterCreate) {
                        handleDateChange("status", created);
                    }
                    setInlineStageName("");
                    setShowInlineNewStage(false);
                }
            } finally {
                setIsCreatingStage(false);
            }
            return;
        }

        // Nova OS (ainda sem ID no banco): guarda na própria OS até salvar
        if (
            availableStages.some(
                (s) => s.name.toLowerCase() === trimmed.toLowerCase()
            )
        ) {
            toast.error(`A etapa "${trimmed}" já existe nesta OS.`);
            return;
        }

        const newStage: OSStageConfig = {
            name: trimmed,
            color: inlineStageColor,
            isDefault: false,
            insertAfter:
                inlineStageAfter && inlineStageAfter !== "Entregue e Finalizado"
                    ? inlineStageAfter
                    : undefined,
        };
        setDraftCustomStages((prev) => [...prev, newStage]);
        if (selectAfterCreate) {
            handleDateChange("status", trimmed);
        }
        setInlineStageName("");
        setShowInlineNewStage(false);
        toast.success(`Etapa "${trimmed}" adicionada só para esta OS!`);
    };

    const handleRemoveInlineStage = async (stageName: string) => {
        const isCurrent =
            (form.status || "").toLowerCase() === stageName.toLowerCase();

        if (editingOrder && onRemoveStageForOrder) {
            const removed = await onRemoveStageForOrder(editingOrder.id, stageName);
            if (removed) {
                setDraftCustomStages((prev) =>
                    prev.filter(
                        (s) => s.name.toLowerCase() !== stageName.toLowerCase()
                    )
                );
                if (isCurrent) {
                    handleDateChange("status", "Plano de corte");
                }
            }
            return;
        }

        setDraftCustomStages((prev) =>
            prev.filter((s) => s.name.toLowerCase() !== stageName.toLowerCase())
        );
        if (isCurrent) {
            handleDateChange("status", "Plano de corte");
        }
        toast.success(`Etapa "${stageName}" removida desta OS.`);
    };

    useEffect(() => {
        const fetchProfiles = async () => {
            try {
                const { data } = await supabase.from('profiles').select('*').order('full_name');
                if (data) {
                    setProfiles(data);
                }
            } catch (error) {
                console.error("Error fetching profiles", error);
            }
        };
        fetchProfiles();
    }, []);

    useEffect(() => {
        const fetchClients = async () => {
            try {
                const { data } = await supabase.from('clients').select('*').order('name');
                if (data) {
                    const mappedClients: Client[] = data.map((item: any) => ({
                        id: item.id,
                        name: item.name,
                        phone: item.phone || "",
                        email: item.email || "",
                        address: item.address || "",
                        city: item.city || "",
                        state: item.state || "",
                        zipCode: item.zip_code || "",
                        document: item.document || "",
                        notes: item.notes || "",
                        type: item.type || "cliente",
                        createdAt: new Date(item.created_at)
                    }));
                    setClients(mappedClients);
                }
            } catch (error) {
                console.error("Error fetching clients", error);
            }
        };
        fetchClients();
    }, []);

    useEffect(() => {
        const initializeForm = async () => {
            if (editingOrder) {
                const localPhones = readLocalOSPhonesMap();
                const matchedClientObj = clients.find(
                    (c) =>
                        (editingOrder.clientId && c.id === editingOrder.clientId) ||
                        c.name.trim().toLowerCase() === (editingOrder.client || "").trim().toLowerCase()
                );
                const resolvedPhone =
                    resolvePhoneFromMap(localPhones, editingOrder) ||
                    matchedClientObj?.phone ||
                    "";

                setForm({
                    ticketNumber: editingOrder.ticketNumber,
                    client: editingOrder.client,
                    clientId: editingOrder.clientId || matchedClientObj?.id || "",
                    clientPhone: resolvedPhone,
                    type: editingOrder.type,
                    action: editingOrder.action,
                    status: editingOrder.status,
                    openDate: new Date(editingOrder.openDate).toISOString().split("T")[0],
                    forecastDate: new Date(editingOrder.forecastDate).toISOString().split("T")[0],
                    completionDate: editingOrder.completionDate
                        ? new Date(editingOrder.completionDate).toISOString().split("T")[0]
                        : "",
                    notes: editingOrder.notes || "",
                    attachments: editingOrder.attachments || [],
                    amount: editingOrder.amount || 0,
                    daysEstimated: editingOrder.daysEstimated || 1,
                    laborLogs: editingOrder.laborLogs || [],
                    tasks: (editingOrder as any).tasks || [],
                });
            } else if (open) {
                let nextNum = 16;
                try {
                    const { data, error } = await supabase
                        .from('service_orders')
                        .select('ticket_number')
                        .order('created_at', { ascending: false });

                    if (!error && data && data.length > 0) {
                        const numbers = data
                            .map(o => {
                                const match = (o.ticket_number || "").match(/OS-(\d+)/);
                                return match ? parseInt(match[1], 10) : 0;
                            })
                            .filter(n => n > 0);
                        
                        if (numbers.length > 0) {
                            const maxNum = Math.max(...numbers);
                            nextNum = Math.max(16, maxNum + 1);
                        } else {
                            nextNum = Math.max(16, data.length + 1);
                        }
                    }
                } catch (err) {
                    console.error("Error determining next OS number:", err);
                }

                setForm({
                    ticketNumber: `OS-${nextNum.toString().padStart(3, '0')}`,
                    client: "",
                    clientId: "",
                    clientPhone: "",
                    type: "Fabricação",
                    action: "",
                    status: "Plano de corte",
                    openDate: new Date().toISOString().split("T")[0],
                    forecastDate: "",
                    completionDate: "",
                    notes: "",
                    attachments: [],
                    amount: 0,
                    daysEstimated: 1,
                    laborLogs: [],
                    tasks: [],
                });
            }
        };

        if (open) {
            setShowInlineNewStage(false);
            setInlineStageName("");
            setSelectAfterCreate(true);
            setDraftCustomStages(editingOrder ? (orderCustomStages || []) : []);
            initializeForm();
        }
    }, [editingOrder, open]);

    const [newTask, setNewTask] = useState({
        title: "",
        environment_name: "",
        assigned_to: "",
        priority: "normal",
        due_date: "",
        estimated_hours: 8
    });

    useEffect(() => {
        if (form.forecastDate && !newTask.due_date) {
            setNewTask(prev => ({ ...prev, due_date: form.forecastDate }));
        }
    }, [form.forecastDate]);

    const handleAddTask = () => {
        if (!newTask.title.trim()) {
            toast.error("O título da tarefa é obrigatório.");
            return;
        }

        const taskToAdd = {
            id: `temp-${Date.now()}`,
            title: newTask.title.trim(),
            environment_name: newTask.environment_name.trim() || null,
            assigned_to: newTask.assigned_to || null,
            priority: newTask.priority,
            due_date: newTask.due_date || form.forecastDate || new Date().toISOString().split("T")[0],
            estimated_hours: Number(newTask.estimated_hours) || 0,
            status: "pending"
        };

        const updatedTasks = [...form.tasks, taskToAdd];
        const totalHours = updatedTasks.reduce((sum, t) => sum + (Number(t.estimated_hours) || 0), 0);
        const suggestedDays = Math.max(1, Math.ceil(totalHours / 8));

        setForm(prev => ({
            ...prev,
            tasks: updatedTasks,
            daysEstimated: suggestedDays
        }));

        setNewTask({
            title: "",
            environment_name: "",
            assigned_to: "",
            priority: "normal",
            due_date: form.forecastDate || new Date().toISOString().split("T")[0],
            estimated_hours: 8
        });
        toast.success("Tarefa adicionada ao cronograma!");
    };

    const handleRemoveTask = (idToRemove: string) => {
        const updatedTasks = form.tasks.filter(t => t.id !== idToRemove);
        const totalHours = updatedTasks.reduce((sum, t) => sum + (Number(t.estimated_hours) || 0), 0);
        const suggestedDays = Math.max(1, Math.ceil(totalHours / 8));

        setForm(prev => ({
            ...prev,
            tasks: updatedTasks,
            daysEstimated: suggestedDays
        }));
        toast.success("Tarefa removida.");
    };

    const handleDateChange = (field: string, value: string) => {
        setForm((prev) => {
            const updates = { ...prev, [field]: value };
            if (field === "completionDate" && value) {
                updates.status = "Entregue e Finalizado";
            }
            if (field === "status" && value === "Entregue e Finalizado") {
                updates.completionDate = new Date().toISOString().split("T")[0];
            }
            return updates;
        });
    };

    const update = (field: string, value: any) => {
        setForm((prev) => ({ ...prev, [field]: value }));
    };

    const addLaborLog = () => {
        const newLog = {
            date: new Date().toISOString().split("T")[0],
            hours: 0,
            description: ""
        };
        update("laborLogs", [...form.laborLogs, newLog]);
    };

    const removeLaborLog = (index: number) => {
        const newLogs = [...form.laborLogs];
        newLogs.splice(index, 1);
        update("laborLogs", newLogs);
    };

    const updateLaborLog = (index: number, field: string, value: any) => {
        const newLogs = [...form.laborLogs];
        let processedValue = value;
        if (field === "hours") {
            processedValue = isNaN(parseFloat(value)) ? 0 : parseFloat(value);
        }
        newLogs[index] = { ...newLogs[index], [field]: processedValue };
        update("laborLogs", newLogs);
    };

    const [attTitle, setAttTitle] = useState("");
    const [attMeasurements, setAttMeasurements] = useState("");
    const [attTag, setAttTag] = useState("Medições / Croqui");

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            setIsUploading(true);
            const fileExt = file.name.split('.').pop() || 'jpg';
            const fileName = `${form.ticketNumber || 'os'}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${fileExt}`;
            const filePath = `service_orders/${fileName}`;

            const { error: uploadError } = await supabase.storage
                .from('attachments')
                .upload(filePath, file);

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('attachments')
                .getPublicUrl(filePath);

            const newItem: OSAttachmentItem = {
                id: `att-${Date.now()}`,
                url: publicUrl,
                title: attTitle.trim() || file.name.replace(/\.[^/.]+$/, ""),
                measurements: attMeasurements.trim() || undefined,
                tag: (attTag as any) || 'Medições / Croqui',
                createdAt: new Date().toISOString()
            };

            update("attachments", [...form.attachments, serializeOSAttachment(newItem)]);
            setAttTitle("");
            setAttMeasurements("");
            toast.success("Foto e medidas adicionadas!");
        } catch (error) {
            console.error('Error uploading file:', error);
            toast.error("Erro ao fazer upload da foto.");
        } finally {
            setIsUploading(false);
        }
    };

    const removeAttachment = (indexToRemove: number) => {
        update("attachments", form.attachments.filter((_, idx) => idx !== indexToRemove));
        toast.info("Foto removida.");
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (form.clientPhone && form.clientPhone.trim()) {
            saveOSClientPhone(
                editingOrder?.id || null,
                form.ticketNumber,
                form.client,
                form.clientId || null,
                form.clientPhone.trim()
            );
        }
        const submitData = {
            ...form,
            clientPhone: form.clientPhone?.trim() || "",
            openDate: new Date(form.openDate),
            forecastDate: new Date(form.forecastDate),
            completionDate: form.completionDate ? new Date(form.completionDate) : undefined,
            attachments: form.attachments,
            clientId: form.clientId,
            amount: form.amount,
            daysEstimated: form.daysEstimated || 1,
            tasks: form.tasks,
            customStages: draftCustomStages,
            laborLogs: form.laborLogs.map(l => {
                const dateObj = l.date ? new Date(l.date) : new Date();
                return {
                    ...l,
                    date: isNaN(dateObj.getTime()) ? new Date() : dateObj,
                    hours: isNaN(Number(l.hours)) ? 0 : Number(l.hours)
                };
            })
        };

        if (editingOrder && onUpdate) {
            onUpdate(editingOrder.id, submitData);
        } else {
            onSubmit(submitData);
        }
        onOpenChange(false);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>
                        {editingOrder ? "Editar Ordem de Serviço" : "Nova Ordem de Serviço"}
                    </DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4">
                    <Tabs defaultValue="geral" className="w-full">
                        <TabsList className="grid w-full grid-cols-5 mb-4">
                            <TabsTrigger value="geral" className="gap-2">
                                <Clipboard className="h-4 w-4" />
                                Geral
                            </TabsTrigger>
                            <TabsTrigger value="observacao" className="gap-2">
                                <MessageSquare className="h-4 w-4" />
                                Obs
                            </TabsTrigger>
                            <TabsTrigger value="arquivos" className="gap-2">
                                <File className="h-4 w-4" />
                                Arquivos
                            </TabsTrigger>
                            <TabsTrigger value="horas" className="gap-2">
                                <Clock className="h-4 w-4" />
                                Horas
                            </TabsTrigger>
                            <TabsTrigger value="tarefas" className="gap-2">
                                <CheckSquare className="h-4 w-4" />
                                Tarefas ({form.tasks.length})
                            </TabsTrigger>
                        </TabsList>

                        <TabsContent value="geral" className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <Label htmlFor="ticketNumber">N° Chamado</Label>
                                    <Input
                                        id="ticketNumber"
                                        value={form.ticketNumber}
                                        onChange={(e) => update("ticketNumber", e.target.value)}
                                        required
                                        placeholder="Ex: OS-123"
                                    />
                                </div>
                                <div>
                                    <Label htmlFor="openDate">Data de Abertura</Label>
                                    <Input
                                        id="openDate"
                                        type="date"
                                        value={form.openDate}
                                        onChange={(e) => update("openDate", e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="col-span-2 flex flex-col gap-2">
                                    <Label htmlFor="client">Cliente</Label>
                                    <Popover open={openClientSelect} onOpenChange={setOpenClientSelect}>
                                        <PopoverTrigger asChild>
                                            <Button
                                                variant="outline"
                                                role="combobox"
                                                aria-expanded={openClientSelect}
                                                className="w-full justify-between font-normal"
                                            >
                                                {form.client
                                                    ? clients.find((client) => client.name === form.client)?.name || form.client
                                                    : "Selecione..."}
                                                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-[400px] p-0" align="start">
                                            <Command>
                                                <CommandInput placeholder="Buscar..." />
                                                <CommandList>
                                                    <CommandEmpty>Nenhum resultado encontrado.</CommandEmpty>
                                                    <CommandGroup>
                                                        {clients.map((client) => (
                                                            <CommandItem
                                                                key={client.id}
                                                                value={client.name}
                                                                onSelect={() => {
                                                                    update("client", client.name);
                                                                    update("clientId", client.id);
                                                                    if (client.phone) {
                                                                        update("clientPhone", client.phone);
                                                                    }
                                                                    setOpenClientSelect(false);
                                                                }}
                                                            >
                                                                <Check
                                                                    className={cn(
                                                                        "mr-2 h-4 w-4",
                                                                        form.client === client.name ? "opacity-100" : "opacity-0"
                                                                    )}
                                                                />
                                                                <div className="flex items-center justify-between w-full">
                                                                    <span>{client.name}</span>
                                                                    {client.phone && (
                                                                        <span className="text-[10px] text-muted-foreground font-mono">
                                                                            {client.phone}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </CommandItem>
                                                        ))}
                                                    </CommandGroup>
                                                </CommandList>
                                            </Command>
                                        </PopoverContent>
                                    </Popover>
                                </div>
                                <div className="col-span-2">
                                    <Label htmlFor="clientPhone" className="flex items-center justify-between">
                                        <span className="flex items-center gap-1.5">
                                            <Phone className="h-3.5 w-3.5 text-primary" />
                                            Celular do Cliente / WhatsApp (Acesso ao Portal)
                                        </span>
                                        <span className="text-[10px] text-amber-400 font-bold">
                                            🔒 Chave de segurança do cliente
                                        </span>
                                    </Label>
                                    <Input
                                        id="clientPhone"
                                        value={form.clientPhone}
                                        onChange={(e) => update("clientPhone", e.target.value)}
                                        placeholder="Ex: (22) 99703-9852"
                                        className="mt-1 font-mono"
                                    />
                                    <p className="text-[10px] text-muted-foreground mt-1">
                                        O cliente usará este número de celular para consultar o andamento dos móveis no Portal do Cliente.
                                    </p>
                                </div>
                                <div>
                                    <Label htmlFor="type">Tipo</Label>
                                    <Select
                                        value={form.type}
                                        onValueChange={(v) => update("type", v as ServiceType)}
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="Fabricação">Fabricação</SelectItem>
                                            <SelectItem value="Assistência">Assistência</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <Label htmlFor="status">Status / Etapa</Label>
                                        <button
                                            type="button"
                                            onClick={() => setShowInlineNewStage((prev) => !prev)}
                                            className="text-[11px] font-bold text-primary hover:underline flex items-center gap-0.5"
                                            title="Adicionar etapa exclusiva somente nesta OS"
                                        >
                                            <Plus className="h-3 w-3" />
                                            {showInlineNewStage ? "Fechar" : "Etapa só desta OS"}
                                        </button>
                                    </div>
                                    <Select
                                        value={form.status}
                                        onValueChange={(v) => {
                                            if (v === "__add_new_stage__") {
                                                setShowInlineNewStage(true);
                                                return;
                                            }
                                            handleDateChange("status", v as ServiceStatus);
                                        }}
                                    >
                                        <SelectTrigger>
                                            <SelectValue>{form.status}</SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {availableStages.map((stage) => {
                                                const dotBg = OS_STAGE_COLORS[stage.color]?.bg || "bg-teal-500";
                                                return (
                                                    <SelectItem key={stage.name} value={stage.name}>
                                                        <span className="inline-flex items-center gap-2">
                                                            <span className={cn("w-2 h-2 rounded-full inline-block shrink-0", dotBg)} />
                                                            <span>{stage.name}</span>
                                                            {!stage.isDefault && (
                                                                <span className="text-[9px] uppercase font-bold text-primary ml-1">
                                                                    (Só desta OS)
                                                                </span>
                                                            )}
                                                        </span>
                                                    </SelectItem>
                                                );
                                            })}
                                            <SelectItem
                                                value="__add_new_stage__"
                                                className="text-primary font-bold border-t border-white/10 mt-1"
                                            >
                                                + Adicionar etapa só nesta OS...
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                {draftCustomStages.length > 0 && (
                                    <div className="col-span-2 flex items-center gap-1.5 flex-wrap px-2.5 py-2 rounded-xl bg-white/[0.02] border border-white/10">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
                                            Extras só desta OS:
                                        </span>
                                        {draftCustomStages.map((st) => {
                                            const dotBg = OS_STAGE_COLORS[st.color]?.bg || "bg-teal-500";
                                            return (
                                                <span
                                                    key={st.name}
                                                    className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 border border-primary/30 text-white"
                                                >
                                                    <span className={cn("w-2 h-2 rounded-full", dotBg)} />
                                                    <span>{st.name}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveInlineStage(st.name)}
                                                        className="text-white/60 hover:text-rose-400 transition-colors ml-0.5"
                                                        title={`Remover etapa extra "${st.name}" desta OS`}
                                                    >
                                                        <X className="h-3 w-3" />
                                                    </button>
                                                </span>
                                            );
                                        })}
                                    </div>
                                )}
                                {showInlineNewStage && (
                                    <div className="col-span-2 p-3 rounded-xl bg-primary/5 border border-primary/25 space-y-3">
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <span className="text-[11px] font-black uppercase tracking-wider text-primary flex items-center gap-1">
                                                <Plus className="h-3.5 w-3.5" />
                                                Nova Etapa Exclusiva desta OS
                                            </span>
                                            <span className="text-[10px] text-muted-foreground">
                                                Não aparece nas outras OS
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            <div>
                                                <Label className="text-[10px] uppercase font-bold text-muted-foreground">
                                                    Nome da nova etapa
                                                </Label>
                                                <Input
                                                    value={inlineStageName}
                                                    onChange={(e) => setInlineStageName(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter") {
                                                            e.preventDefault();
                                                            handleCreateInlineStage();
                                                        }
                                                    }}
                                                    placeholder="Ex: Vidraçaria, Pintura / Laca..."
                                                    maxLength={60}
                                                    className="h-8 text-xs mt-1"
                                                />
                                            </div>
                                            <div>
                                                <Label className="text-[10px] uppercase font-bold text-muted-foreground">
                                                    Inserir depois de
                                                </Label>
                                                <Select
                                                    value={inlineStageAfter}
                                                    onValueChange={setInlineStageAfter}
                                                >
                                                    <SelectTrigger className="h-8 text-xs mt-1">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {availableStages
                                                            .filter((s) => s.name !== "Entregue e Finalizado")
                                                            .map((s) => (
                                                                <SelectItem key={s.name} value={s.name}>
                                                                    Após: {s.name}
                                                                </SelectItem>
                                                            ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-[10px] font-bold uppercase text-muted-foreground mr-1">
                                                    Cor:
                                                </span>
                                                {CUSTOM_STAGE_COLOR_OPTIONS.map((colorKey) => {
                                                    const spec = OS_STAGE_COLORS[colorKey];
                                                    return (
                                                        <button
                                                            key={colorKey}
                                                            type="button"
                                                            title={spec.label}
                                                            onClick={() => setInlineStageColor(colorKey)}
                                                            className={cn(
                                                                "w-5 h-5 rounded-full border-2 transition-all",
                                                                spec.bg,
                                                                inlineStageColor === colorKey
                                                                    ? "border-white scale-110 ring-1 ring-primary"
                                                                    : "border-transparent opacity-70 hover:opacity-100"
                                                            )}
                                                        />
                                                    );
                                                })}
                                            </div>
                                            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-white/80 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={selectAfterCreate}
                                                    onChange={(e) => setSelectAfterCreate(e.target.checked)}
                                                    className="rounded border-white/20"
                                                />
                                                Selecionar agora
                                            </label>
                                        </div>
                                        <div className="flex items-center justify-end gap-1.5">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setShowInlineNewStage(false)}
                                                className="h-7 text-xs px-2.5"
                                            >
                                                Cancelar
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                disabled={!inlineStageName.trim() || isCreatingStage}
                                                onClick={handleCreateInlineStage}
                                                className="h-7 text-xs px-3 font-bold gap-1"
                                            >
                                                <Plus className="h-3.5 w-3.5" />
                                                Adicionar só nesta OS
                                            </Button>
                                        </div>
                                    </div>
                                )}
                                <div className="col-span-2">
                                    <Label htmlFor="action">Ação</Label>
                                    <Input
                                        id="action"
                                        value={form.action}
                                        onChange={(e) => update("action", e.target.value)}
                                        required
                                        placeholder="Descrição do serviço"
                                    />
                                </div>
                                <div>
                                    <Label htmlFor="forecastDate">Previsão</Label>
                                    <Input
                                        id="forecastDate"
                                        type="date"
                                        value={form.forecastDate}
                                        onChange={(e) => update("forecastDate", e.target.value)}
                                        required
                                    />
                                </div>
                                <div>
                                    <Label htmlFor="completionDate">Conclusão</Label>
                                    <Input
                                        id="completionDate"
                                        type="date"
                                        value={form.completionDate}
                                        onChange={(e) => handleDateChange("completionDate", e.target.value)}
                                    />
                                </div>
                                <div>
                                    <Label htmlFor="daysEstimated">Dias Estimados</Label>
                                    <Input
                                        id="daysEstimated"
                                        type="number"
                                        min="1"
                                        value={form.daysEstimated}
                                        onChange={(e) => update("daysEstimated", parseInt(e.target.value) || 1)}
                                        placeholder="1"
                                        required
                                    />
                                </div>
                                {isAdmin && (
                                    <div>
                                        <Label htmlFor="amount">Valor do Serviço (R$)</Label>
                                        <Input
                                            id="amount"
                                            type="number"
                                            step="0.01"
                                            value={form.amount}
                                            onChange={(e) => update("amount", parseFloat(e.target.value) || 0)}
                                            placeholder="0,00"
                                            className="font-bold text-green-700"
                                        />
                                    </div>
                                )}
                            </div>
                        </TabsContent>

                        <TabsContent value="observacao" className="space-y-4">
                            <Label htmlFor="notes">Observações Técnicas</Label>
                            <Textarea
                                id="notes"
                                value={form.notes}
                                onChange={(e) => update("notes", e.target.value)}
                                placeholder="Instruções para a produção..."
                                className="min-h-[200px]"
                            />
                        </TabsContent>

                        <TabsContent value="arquivos" className="space-y-4">
                            <div className="p-4 bg-muted/20 border border-white/10 rounded-2xl space-y-4">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <Camera className="h-5 w-5 text-amber-400" />
                                        <h4 className="text-sm font-black uppercase text-white">Adicionar Foto do Local / Medições</h4>
                                    </div>
                                    <span className="text-[10px] text-muted-foreground uppercase font-bold">
                                        {form.attachments.length} foto(s) anexada(s)
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                        <Label className="text-[10px] uppercase font-bold text-muted-foreground">Local / Título</Label>
                                        <Input
                                            value={attTitle}
                                            onChange={(e) => setAttTitle(e.target.value)}
                                            placeholder="Ex: Parede Principal Cozinha"
                                            className="h-8 text-xs mt-1"
                                        />
                                    </div>
                                    <div>
                                        <Label className="text-[10px] uppercase font-bold text-muted-foreground">Tipo</Label>
                                        <Select value={attTag} onValueChange={setAttTag}>
                                            <SelectTrigger className="h-8 text-xs mt-1">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent className="bg-slate-900 border-white/10 text-xs">
                                                <SelectItem value="Medições / Croqui">📐 Medições / Croqui</SelectItem>
                                                <SelectItem value="Foto do Local">📸 Foto do Local</SelectItem>
                                                <SelectItem value="Projeto 3D">💻 Projeto 3D</SelectItem>
                                                <SelectItem value="Instalação">🔨 Instalação</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div>
                                        <Label className="text-[10px] uppercase font-bold text-muted-foreground">Medidas / Anotação</Label>
                                        <Input
                                            value={attMeasurements}
                                            onChange={(e) => setAttMeasurements(e.target.value)}
                                            placeholder="Ex: 3,45m x 2,60m • tomada 1,10m"
                                            className="h-8 text-xs mt-1 font-mono"
                                        />
                                    </div>
                                </div>

                                <div className="flex items-center justify-between pt-2 border-t border-white/5">
                                    <p className="text-[10px] text-muted-foreground">
                                        Anexe fotos tiradas com o celular ou esboços de medidas com trena.
                                    </p>
                                    <div>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            id="os-form-file-upload"
                                            className="hidden"
                                            onChange={handleFileUpload}
                                        />
                                        <Button
                                            type="button"
                                            disabled={isUploading}
                                            onClick={() => document.getElementById('os-form-file-upload')?.click()}
                                            className="bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-wider rounded-xl gap-2 h-9 shadow-lg shadow-amber-500/10"
                                        >
                                            {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                                            Selecionar & Salvar Foto
                                        </Button>
                                    </div>
                                </div>
                            </div>

                            {/* Grade de Fotos Anexadas */}
                            <div className="space-y-2">
                                <Label className="text-xs font-black uppercase tracking-wider text-muted-foreground">Fotos e Medidas Registradas ({form.attachments.length})</Label>
                                {form.attachments.length === 0 ? (
                                    <p className="text-xs text-muted-foreground italic text-center py-8 border border-dashed rounded-xl bg-white/[0.01]">
                                        Nenhuma foto anexada a esta OS ainda.
                                    </p>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-h-[260px] overflow-y-auto pr-1">
                                        {form.attachments.map((rawAtt, idx) => {
                                            const item = parseOSAttachment(rawAtt);
                                            return (
                                                <div key={idx} className="bg-card/60 border border-white/10 rounded-xl overflow-hidden shadow-sm flex flex-col justify-between group">
                                                    <div className="relative aspect-video bg-black/40 overflow-hidden">
                                                        <img src={item.url} alt={item.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                                                        <div className="absolute top-1.5 left-1.5">
                                                            <span className="text-[9px] font-black uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded text-amber-400 border border-amber-400/30">
                                                                {item.tag || 'Foto'}
                                                            </span>
                                                        </div>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => removeAttachment(idx)}
                                                            className="absolute top-1.5 right-1.5 text-rose-400 bg-black/80 hover:bg-rose-500 hover:text-white h-6 w-6 p-0 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"
                                                        >
                                                            <Trash2 className="h-3 w-3" />
                                                        </Button>
                                                    </div>
                                                    <div className="p-2 space-y-1">
                                                        <p className="text-xs font-bold text-white truncate">{item.title || "Foto"}</p>
                                                        {item.measurements && (
                                                            <p className="text-[10px] font-mono text-amber-300 truncate bg-amber-500/10 px-1.5 py-0.5 rounded flex items-center gap-1">
                                                                <Ruler className="h-2.5 w-2.5 shrink-0" />
                                                                {item.measurements}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </TabsContent>

                        <TabsContent value="horas" className="space-y-4">
                            <div className="flex justify-between items-center">
                                <Label>Lançamentos de Horas</Label>
                                <Button type="button" variant="outline" size="sm" onClick={addLaborLog} className="gap-1">
                                    <Plus className="h-4 w-4" />
                                    Adicionar
                                </Button>
                            </div>
                            <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2">
                                {form.laborLogs.length === 0 ? (
                                    <p className="text-sm text-muted-foreground italic text-center py-6 border rounded-lg">
                                        Nenhuma hora lançada.
                                    </p>
                                ) : (
                                    form.laborLogs.map((log, index) => (
                                        <div key={index} className="p-3 border rounded-lg bg-card/50 space-y-3 relative group">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="absolute top-2 right-2 text-red-500 h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                                                onClick={() => removeLaborLog(index)}
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                            <div className="grid grid-cols-2 gap-3">
                                                <Input
                                                    type="date"
                                                    value={typeof log.date === 'string' ? log.date : new Date(log.date).toISOString().split('T')[0]}
                                                    onChange={(e) => updateLaborLog(index, "date", e.target.value)}
                                                    className="h-8 text-xs"
                                                />
                                                 <Input
                                                     type="number"
                                                     step="0.5"
                                                     value={log.hours}
                                                     onChange={(e) => updateLaborLog(index, "hours", e.target.value)}
                                                     className="h-8 text-xs"
                                                     placeholder="Horas"
                                                 />
                                            </div>
                                            <Input
                                                value={log.description}
                                                onChange={(e) => updateLaborLog(index, "description", e.target.value)}
                                                placeholder="Descrição do trabalho..."
                                                className="h-8 text-xs"
                                            />
                                        </div>
                                    ))
                                )}
                            </div>
                        </TabsContent>

                        <TabsContent value="arquivos" className="space-y-4">
                            <Label htmlFor="file-upload" className="cursor-pointer">
                                <div className="flex flex-col items-center justify-center py-8 border-2 border-dashed border-primary/20 rounded-lg hover:bg-primary/5 transition-colors">
                                    {isUploading ? (
                                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                    ) : (
                                        <>
                                            <Upload className="h-8 w-8 text-muted-foreground mb-2" />
                                            <span className="text-sm font-medium">Anexar arquivos</span>
                                        </>
                                    )}
                                </div>
                                <Input id="file-upload" type="file" className="hidden" onChange={handleFileUpload} disabled={isUploading} />
                            </Label>
                            <div className="space-y-2">
                                {form.attachments.map((url, index) => (
                                    <div key={index} className="flex items-center justify-between p-2 bg-muted/50 rounded-lg text-xs">
                                        <span className="truncate flex-1 mr-2">{url.split('/').pop()}</span>
                                        <div className="flex gap-1">
                                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => window.open(url, '_blank')}>
                                                <ExternalLink className="h-3 w-3" />
                                            </Button>
                                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-red-500" onClick={() => removeAttachment(url)}>
                                                <X className="h-3 w-3" />
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </TabsContent>

                        <TabsContent value="tarefas" className="space-y-4">
                            <div className="bg-muted/30 border border-white/5 p-4 rounded-2xl space-y-3">
                                <Label className="text-xs font-black uppercase tracking-wider text-primary">Nova Atividade para a Produção</Label>
                                
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-bold text-muted-foreground uppercase">Título da Tarefa</Label>
                                        <Input 
                                            placeholder="Ex: Corte de chapas" 
                                            value={newTask.title}
                                            onChange={(e) => setNewTask(prev => ({ ...prev, title: e.target.value }))}
                                            className="h-9 text-xs"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-bold text-muted-foreground uppercase">Ambiente/Cômodo</Label>
                                        <Input 
                                            placeholder="Ex: Cozinha, Quarto" 
                                            value={newTask.environment_name}
                                            onChange={(e) => setNewTask(prev => ({ ...prev, environment_name: e.target.value }))}
                                            className="h-9 text-xs"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-bold text-muted-foreground uppercase">Colaborador Responsável</Label>
                                        <Select 
                                            value={newTask.assigned_to} 
                                            onValueChange={(val) => setNewTask(prev => ({ ...prev, assigned_to: val }))}
                                        >
                                            <SelectTrigger className="h-9 text-xs">
                                                <SelectValue placeholder="Selecione..." />
                                            </SelectTrigger>
                                            <SelectContent className="bg-slate-900 border-white/10 text-xs">
                                                {profiles.map((p) => (
                                                    <SelectItem key={p.id} value={p.id}>{p.full_name || p.email}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-bold text-muted-foreground uppercase">Horas Estimadas</Label>
                                        <Input 
                                            type="number"
                                            value={newTask.estimated_hours}
                                            onChange={(e) => setNewTask(prev => ({ ...prev, estimated_hours: parseInt(e.target.value) || 0 }))}
                                            className="h-9 text-xs"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-bold text-muted-foreground uppercase">Prioridade</Label>
                                        <Select 
                                            value={newTask.priority} 
                                            onValueChange={(val) => setNewTask(prev => ({ ...prev, priority: val }))}
                                        >
                                            <SelectTrigger className="h-9 text-xs">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent className="bg-slate-900 border-white/10 text-xs">
                                                <SelectItem value="low">Baixa</SelectItem>
                                                <SelectItem value="normal">Normal</SelectItem>
                                                <SelectItem value="high">Alta</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-bold text-muted-foreground uppercase">Prazo</Label>
                                        <Input 
                                            type="date"
                                            value={newTask.due_date}
                                            onChange={(e) => setNewTask(prev => ({ ...prev, due_date: e.target.value }))}
                                            className="h-9 text-xs"
                                        />
                                    </div>
                                    <Button 
                                        type="button" 
                                        onClick={handleAddTask}
                                        className="h-9 bg-primary text-black font-bold uppercase text-[10px] tracking-wider rounded-xl gap-1 shadow-lg shrink-0"
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                        Adicionar Tarefa
                                    </Button>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label className="text-xs font-black uppercase tracking-wider text-muted-foreground">Cronograma de Atividades ({form.tasks.length})</Label>
                                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-2">
                                    {form.tasks.length === 0 ? (
                                        <p className="text-xs text-muted-foreground italic text-center py-8 border border-dashed rounded-xl bg-white/[0.01]">
                                            Nenhuma tarefa planejada para esta OS. Adicione tarefas para estimar o tempo dinamicamente.
                                        </p>
                                    ) : (
                                        form.tasks.map((task, idx) => {
                                            const assignedProfile = profiles.find(p => p.id === task.assigned_to);
                                            const collaboratorName = assignedProfile ? (assignedProfile.full_name || assignedProfile.email) : "Não Atribuído";
                                            return (
                                                <div key={task.id || idx} className="flex items-center justify-between p-3 bg-white/[0.02] border border-white/5 rounded-xl hover:bg-white/[0.04] transition-all text-xs">
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                                                            <span className="font-extrabold text-white text-xs">{task.title}</span>
                                                            {task.environment_name && (
                                                                <span className="text-[9px] bg-white/5 border border-white/10 px-2 py-0.5 rounded-full text-slate-300">
                                                                    {task.environment_name}
                                                                </span>
                                                            )}
                                                            <span className="text-[9px] bg-primary/10 border border-primary/20 text-primary px-2 py-0.5 rounded-full font-bold">
                                                                {task.estimated_hours}h estimadas
                                                            </span>
                                                            <span className="text-[9px] text-muted-foreground font-semibold">
                                                                Resp: {collaboratorName}
                                                            </span>
                                                        </div>
                                                        <p className="text-[10px] text-muted-foreground/60">
                                                            Prazo: {task.due_date ? new Date(task.due_date + "T12:00:00").toLocaleDateString("pt-BR") : "Não Definido"} • Prioridade: <span className="uppercase font-bold">{task.priority}</span>
                                                        </p>
                                                    </div>
                                                    <Button 
                                                        type="button" 
                                                        variant="ghost" 
                                                        size="sm" 
                                                        className="text-red-500 hover:bg-red-500/10 h-8 w-8 p-0 shrink-0"
                                                        onClick={() => handleRemoveTask(task.id)}
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>

                            {form.tasks.length > 0 && (
                                <div className="p-3 bg-primary/5 border border-primary/10 rounded-xl text-center">
                                    <p className="text-xs font-bold text-primary uppercase">
                                        Carga total: {form.tasks.reduce((sum, t) => sum + (Number(t.estimated_hours) || 0), 0)} Horas • Sugerido na OS: {form.daysEstimated} Dias Úteis
                                    </p>
                                </div>
                            )}
                        </TabsContent>
                    </Tabs>

                    <div className="flex justify-end gap-2 pt-4">
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                            Cancelar
                        </Button>
                        <Button type="submit">
                            {editingOrder ? "Salvar Alterações" : "Criar Ordem de Serviço"}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
};

export default ServiceOrderFormDialog;
