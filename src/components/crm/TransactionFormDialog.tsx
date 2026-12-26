import { useState, useEffect, useMemo } from "react";
import { addMonths } from "date-fns";
import { Check, ChevronsUpDown, FileImage, Upload, X, Layers, Zap, CreditCard, Percent } from "lucide-react";
import { cn } from "@/lib/utils";
import { Transaction, CATEGORIES, ACTIVE_CATEGORIES, LEGACY_CATEGORIES, PAYMENT_METHODS, FINANCIAL_INSTITUTIONS, TransactionType, TransactionStatus, SUBCATEGORIES } from "@/types/finance";
import { Client } from "@/types/client";
import { ServiceOrder } from "@/types/serviceOrder";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { NextGenCostSplitter } from "./NextGenCostSplitter";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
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

interface TransactionFormDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (transaction: Omit<Transaction, "id"> | Omit<Transaction, "id">[]) => void;
    onUpdate?: (id: string, updates: Partial<Transaction>, applyToAllInstallments?: boolean) => void;
    editingTransaction?: Transaction | null;
    initialType?: TransactionType | "transfer";
    initialCardSale?: boolean;
}

const parseInputDate = (dateStr: string): Date | undefined => {
    if (!dateStr) return undefined;
    if (dateStr.includes('/')) {
        const parts = dateStr.split('/');
        if (parts.length === 3) {
            const day = parseInt(parts[0], 10);
            const month = parseInt(parts[1], 10) - 1;
            const year = parseInt(parts[2], 10);
            const d = new Date(year, month, day, 12, 0, 0);
            return isNaN(d.getTime()) ? undefined : d;
        }
    }
    const d = new Date(dateStr + (dateStr.includes('T') ? '' : 'T12:00:00'));
    return isNaN(d.getTime()) ? undefined : d;
};

const safeFormatDateInput = (dateVal: any): string => {
    if (!dateVal) return "";
    const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
    return d && !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : "";
};


const TransactionFormDialog = ({
    open,
    onOpenChange,
    onSubmit,
    onUpdate,
    editingTransaction,
    initialType = "expense",
    initialCardSale = false,
}: TransactionFormDialogProps) => {
    const [type, setType] = useState<TransactionType | "transfer">(initialType);
    const [category, setCategory] = useState("");
    const [status, setStatus] = useState<TransactionStatus>("pending");
    const [isInstallment, setIsInstallment] = useState(false);
    const [installmentsCount, setInstallmentsCount] = useState("2");
    const [installmentMode, setInstallmentMode] = useState<'total' | 'per_installment'>('total');
    const [isRecurring, setIsRecurring] = useState(false);
    const [recurringCount, setRecurringCount] = useState("12");
    const [isUploading, setIsUploading] = useState(false);
    const [destinationInstitution, setDestinationInstitution] = useState("");
    const [isSplitPayment, setIsSplitPayment] = useState(false);
    const [splits, setSplits] = useState([
        { method: "Dinheiro", amount: "", institution: "Dinheiro" },
        { method: "Pix", amount: "", institution: "Banco Itaú" }
    ]);

    // Venda em Cartão (Valor Bruto Total + Desconto automático da Taxa da Maquininha)
    const [isCardSaleWithFee, setIsCardSaleWithFee] = useState(false);
    const [cardFeePercent, setCardFeePercent] = useState("");
    const [cardFeeAmount, setCardFeeAmount] = useState("");
    const [cardNetReceived, setCardNetReceived] = useState("");
    const [lastCardFieldEdited, setLastCardFieldEdited] = useState<'percent' | 'fee' | 'net'>('net');

    const savedTaxa10 = useMemo(() => parseFloat(localStorage.getItem("bjl_card_fee_10") || "11") || 11, [open]);
    const savedTaxa21 = useMemo(() => parseFloat(localStorage.getItem("bjl_card_fee_21") || "18") || 18, [open]);
    const [isCostSplit, setIsCostSplit] = useState(false);
    const [costSplits, setCostSplits] = useState<Array<{ client: string; amount: string; description: string; color?: string }>>([
        { client: "", amount: "", description: "" }
    ]);
    const [costSplitsDirty, setCostSplitsDirty] = useState(false);
    const [hadOriginalCostSplits, setHadOriginalCostSplits] = useState(false);
    const [isLoadingSplits, setIsLoadingSplits] = useState(false);
    const [applyToAllInstallments, setApplyToAllInstallments] = useState(true);

    const installmentInfo = useMemo(() => {
        if (!editingTransaction) return null;
        const match = editingTransaction.description.match(/^(.*?)\s*\((\d+)\/(\d+)\)\s*$/) ||
                      editingTransaction.description.match(/(?:parcela\s+(\d+)\/(\d+));?\s*(.*)/i);
        if (match) {
            const current = parseInt(match[2] || match[1], 10);
            const total = parseInt(match[3] || match[2], 10);
            const baseTitle = (match[1] || match[3] || '').trim();
            if (total > 1) {
                return { current, total, baseTitle };
            }
        }
        return null;
    }, [editingTransaction]);

    const [clients, setClients] = useState<Client[]>([]);
    const [serviceOrders, setServiceOrders] = useState<ServiceOrder[]>([]);
    const [openClientSelect, setOpenClientSelect] = useState(false);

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
                        createdAt: new Date(item.created_at)
                    }));
                    setClients(mappedClients);
                }
            } catch (error) {
                console.error("Error fetching clients", error);
            }
        };

        const fetchOrders = async () => {
            try {
                const { data } = await supabase.from('service_orders').select('*').order('created_at', { ascending: false });
                if (data) {
                    const mappedOrders: ServiceOrder[] = data.map((o: any) => ({
                        id: o.id,
                        ticketNumber: o.ticket_number,
                        openDate: new Date(o.open_date + 'T12:00:00'),
                        client: o.client,
                        type: o.type,
                        action: o.action,
                        status: o.status,
                        forecastDate: new Date(o.forecast_date + 'T12:00:00'),
                        completionDate: o.completion_date ? new Date(o.completion_date + 'T12:00:00') : undefined
                    })).sort((a: ServiceOrder, b: ServiceOrder) => {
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
                }
            } catch (error) {
                console.error("Error fetching service orders", error);
            }
        };

        fetchClients();
        fetchOrders();
    }, []);

    const [form, setForm] = useState({
        description: "",
        amount: "",
        contact: "",
        service: "",
        financialInstitution: "",
        subcategory: "",
        invoiceNumber: "",
        paymentMethod: "",
        competenceDate: new Date().toISOString().split('T')[0],
        dueDate: new Date().toISOString().split('T')[0],
        paymentDate: "",
        orderService: "",
        boletoUrl: "",
    });

    useEffect(() => {
        let cancelled = false;

        const mapSplitsToForm = (splitsList: Array<{ client: string; amount: number; description?: string }>) =>
            splitsList.map(cs => {
                let color = "";
                let description = cs.description || "";
                const colorRegex = /^([🔴🟢🔵🟡🟠🟣⚫])\s*(.*)$/;
                const match = description.match(colorRegex);
                if (match) {
                    color = match[1];
                    description = match[2];
                }
                return {
                    client: cs.client,
                    amount: cs.amount.toString(),
                    description: description,
                    color: color
                };
            });

        if (editingTransaction) {
            setIsCardSaleWithFee(false);
            setCardFeePercent("");
            setCardFeeAmount("");
            setCardNetReceived("");
            setCostSplitsDirty(false);
            setType(editingTransaction.type);
            setCategory(editingTransaction.category);
            setStatus(editingTransaction.status);
            setForm({
                description: editingTransaction.description,
                amount: editingTransaction.amount.toString(),
                contact: editingTransaction.contact,
                service: editingTransaction.service,
                financialInstitution: editingTransaction.financialInstitution,
                subcategory: editingTransaction.subcategory,
                invoiceNumber: editingTransaction.invoiceNumber,
                paymentMethod: editingTransaction.paymentMethod,
                competenceDate: safeFormatDateInput(editingTransaction.competenceDate) || new Date().toISOString().split('T')[0],
                dueDate: safeFormatDateInput(editingTransaction.dueDate) || new Date().toISOString().split('T')[0],
                paymentDate: safeFormatDateInput(editingTransaction.paymentDate),
                orderService: editingTransaction.orderService || "",
                boletoUrl: editingTransaction.boletoUrl || "",
            });
            // Populate cost splits if they exist in memory, or fetch fallback from Supabase to prevent race conditions right after NF import
            if (editingTransaction.costSplits && editingTransaction.costSplits.length > 0) {
                setIsLoadingSplits(false);
                setIsCostSplit(true);
                setHadOriginalCostSplits(true);
                setCostSplits(mapSplitsToForm(editingTransaction.costSplits));
            } else {
                setIsCostSplit(false);
                setHadOriginalCostSplits(false);
                setCostSplits([{ client: "", amount: "", description: "" }]);

                if (editingTransaction.type === 'expense' && editingTransaction.id) {
                    setIsLoadingSplits(true);
                    supabase
                        .from('transaction_allocations')
                        .select('client_name, amount, description')
                        .eq('transaction_id', editingTransaction.id)
                        .then(({ data }) => {
                            if (cancelled) return;
                            setIsLoadingSplits(false);
                            if (!data || data.length === 0) return;
                            const dbSplits = data.map((a: any) => ({
                                client: a.client_name,
                                amount: Number(a.amount),
                                description: a.description || ""
                            }));
                            setIsCostSplit(true);
                            setHadOriginalCostSplits(true);
                            setCostSplits(mapSplitsToForm(dbSplits));
                        }, () => {
                            if (!cancelled) setIsLoadingSplits(false);
                        });
                } else {
                    setIsLoadingSplits(false);
                }
            }
        } else {
            // Reset Default state
            const todayIso = new Date().toISOString().split('T')[0];
            setIsLoadingSplits(false);
            setCostSplitsDirty(false);
            setHadOriginalCostSplits(false);
            setType(initialCardSale ? "income" : initialType);
            setCategory(initialCardSale ? "Receita com Serviço" : "");
            setStatus(initialCardSale ? "paid" : "pending");
            setForm({
                description: "",
                amount: "",
                contact: "",
                service: "",
                financialInstitution: initialCardSale ? "Banco Itaú" : "",
                subcategory: initialCardSale ? "Valor Total" : "",
                invoiceNumber: "",
                paymentMethod: initialCardSale ? "Cartão de Crédito" : "",
                competenceDate: todayIso,
                dueDate: todayIso,
                paymentDate: initialCardSale ? todayIso : "",
                orderService: "",
                boletoUrl: "",
            });
            setIsInstallment(false);
            setInstallmentsCount("2");
            setInstallmentMode('total');
            setIsRecurring(false);
            setRecurringCount("12");
            setDestinationInstitution("");
            setIsSplitPayment(false);
            setSplits([
                { method: "Dinheiro", amount: "", institution: "Dinheiro" },
                { method: "Pix", amount: "", institution: "Banco Itaú" }
            ]);
            setIsCostSplit(false);
            setCostSplits([{ client: "", amount: "", description: "" }]);
            setIsCardSaleWithFee(Boolean(initialCardSale));
            setCardFeePercent("");
            setCardFeeAmount("");
            setCardNetReceived("");
            setLastCardFieldEdited('net');
        }

        return () => {
            cancelled = true;
        };
    }, [editingTransaction, open, initialType, initialCardSale]);

    // Recalcula automaticamente desconto/líquido quando o Valor Total Bruto muda
    const syncCardValuesForGross = (grossStr: string, mode = lastCardFieldEdited, pctStr = cardFeePercent, feeStr = cardFeeAmount, netStr = cardNetReceived) => {
        const gross = parseFloat(grossStr) || 0;
        if (gross <= 0) return;
        if (mode === 'percent' && pctStr !== "") {
            const pct = Math.max(0, parseFloat(pctStr) || 0);
            const fee = Number(((gross * pct) / 100).toFixed(2));
            const net = Number(Math.max(0, gross - fee).toFixed(2));
            setCardFeeAmount(fee.toFixed(2));
            setCardNetReceived(net.toFixed(2));
        } else if (mode === 'net' && netStr !== "") {
            const net = Math.max(0, parseFloat(netStr) || 0);
            const fee = Number(Math.max(0, gross - net).toFixed(2));
            const pct = gross > 0 ? Number(((fee / gross) * 100).toFixed(2)) : 0;
            setCardFeeAmount(fee.toFixed(2));
            setCardFeePercent(pct.toString());
        } else if (mode === 'fee' && feeStr !== "") {
            const fee = Math.max(0, parseFloat(feeStr) || 0);
            const net = Number(Math.max(0, gross - fee).toFixed(2));
            const pct = gross > 0 ? Number(((fee / gross) * 100).toFixed(2)) : 0;
            setCardNetReceived(net.toFixed(2));
            setCardFeePercent(pct.toString());
        }
    };

    const handleCardPercentChange = (val: string) => {
        setLastCardFieldEdited('percent');
        setCardFeePercent(val);
        const gross = parseFloat(form.amount) || 0;
        const pct = Math.max(0, parseFloat(val) || 0);
        if (gross > 0 && val !== "") {
            const fee = Number(((gross * pct) / 100).toFixed(2));
            const net = Number(Math.max(0, gross - fee).toFixed(2));
            setCardFeeAmount(fee.toFixed(2));
            setCardNetReceived(net.toFixed(2));
        } else if (val === "") {
            setCardFeeAmount("");
            setCardNetReceived("");
        }
    };

    const handleCardFeeAmountChange = (val: string) => {
        setLastCardFieldEdited('fee');
        setCardFeeAmount(val);
        const gross = parseFloat(form.amount) || 0;
        const fee = Math.max(0, parseFloat(val) || 0);
        if (gross > 0 && val !== "") {
            const net = Number(Math.max(0, gross - fee).toFixed(2));
            const pct = Number(((fee / gross) * 100).toFixed(2));
            setCardNetReceived(net.toFixed(2));
            setCardFeePercent(pct.toString());
        } else if (val === "") {
            setCardFeePercent("");
            setCardNetReceived("");
        }
    };

    const handleCardNetReceivedChange = (val: string) => {
        setLastCardFieldEdited('net');
        setCardNetReceived(val);
        const gross = parseFloat(form.amount) || 0;
        const net = Math.max(0, parseFloat(val) || 0);
        if (gross > 0 && val !== "") {
            const fee = Number(Math.max(0, gross - net).toFixed(2));
            const pct = Number(((fee / gross) * 100).toFixed(2));
            setCardFeeAmount(fee.toFixed(2));
            setCardFeePercent(pct.toString());
        } else if (val === "") {
            setCardFeeAmount("");
            setCardFeePercent("");
        }
    };

    const handleToggleCardSaleMode = (checked: boolean) => {
        setIsCardSaleWithFee(checked);
        if (checked) {
            const todayIso = new Date().toISOString().split('T')[0];
            setIsSplitPayment(false);
            if (!category) setCategory("Receita com Serviço");
            setForm((prev) => ({
                ...prev,
                subcategory: prev.subcategory || "Valor Total",
                paymentMethod: prev.paymentMethod && prev.paymentMethod.toLowerCase().includes("cart")
                    ? prev.paymentMethod
                    : "Cartão de Crédito",
                financialInstitution: prev.financialInstitution || "Banco Itaú",
                paymentDate: prev.paymentDate || todayIso,
            }));
            setStatus("paid");
        }
    };

    const handleUpdateField = (field: string, value: string) => {
        if (field === 'amount' && isCardSaleWithFee && type === 'income') {
            syncCardValuesForGross(value);
        }
        setForm((prev) => {
            const newState = { ...prev, [field]: value };

            // Regra: Se preencher data de efetivação, status vira concluído (paid)
            if (field === 'paymentDate') {
                if (value) {
                    setStatus('paid');
                } else {
                    setStatus('pending');
                }
            }

            // Regra: Se selecionar uma OS no campo serviço, preencher cliente e número da OS automaticamente
            if (field === 'service') {
                const trimmedVal = value.trim();
                const selectedOS = serviceOrders.find(os => {
                    const tNum = (os.ticketNumber || "").trim();
                    const opt1 = `${tNum} - ${os.action || ""}`.trim();
                    const opt2 = `${tNum} - ${(os.client || "").trim()}${os.action ? ` (${os.action.trim()})` : ""}`.trim();
                    return (
                        opt1.toLowerCase() === trimmedVal.toLowerCase() ||
                        opt2.toLowerCase() === trimmedVal.toLowerCase() ||
                        tNum.toLowerCase() === trimmedVal.toLowerCase() ||
                        (tNum && trimmedVal.toLowerCase().startsWith(tNum.toLowerCase() + " "))
                    );
                });
                if (selectedOS) {
                    if (!prev.contact) {
                        newState.contact = selectedOS.client;
                    }
                    newState.orderService = selectedOS.ticketNumber;
                } else {
                    const osMatch = trimmedVal.match(/\b(OS[-\s]*\d+)/i);
                    if (osMatch) {
                        newState.orderService = osMatch[1].toUpperCase().replace(/\s+/, '-');
                    } else if (!trimmedVal) {
                        newState.orderService = "";
                    }
                }
            }
            return newState;
        });
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            setIsUploading(true);
            const fileExt = file.name.split('.').pop();
            const fileName = `${Math.random().toString(36).substring(2, 15)}_${Date.now()}.${fileExt}`;
            const filePath = `boletos/${fileName}`;

            const { data, error } = await supabase.storage
                .from('attachments')
                .upload(filePath, file);

            if (error) throw error;

            const { data: { publicUrl } } = supabase.storage
                .from('attachments')
                .getPublicUrl(filePath);

            handleUpdateField("boletoUrl", publicUrl);
        } catch (error) {
            console.error('Error uploading file:', error);
            alert("Erro ao fazer upload do arquivo. Verifique se o bucket 'attachments' existe no Supabase.");
        } finally {
            setIsUploading(false);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const amount = Number(form.amount);

        const baseSubmitData = {
            ...form,
            amount: amount,
            type: type === 'transfer' ? 'expense' : type,
            category: type === 'transfer' ? 'Transferência' : category,
            status,
            competenceDate: parseInputDate(form.competenceDate) || new Date(),
            dueDate: parseInputDate(form.dueDate) || new Date(),
            paymentDate: form.paymentDate ? (parseInputDate(form.paymentDate) || null) : null,
            // Ensure recurring fields are consistent if we add them later
        };

        const amountChanged = editingTransaction
            ? Math.abs(amount - Number(editingTransaction.amount)) > 0.009
            : false;

        if (editingTransaction && isLoadingSplits && (costSplitsDirty || amountChanged)) {
            alert("Aguarde um instante enquanto os rateios deste lançamento terminam de carregar.");
            return;
        }

        const shouldUpdateSplits = !editingTransaction || costSplitsDirty || (isCostSplit && amountChanged);

        let formattedSplits: any[] | undefined = undefined;
        if (shouldUpdateSplits && isCostSplit && type === 'expense') {
            const validSplits = costSplits.filter(s => s.client && s.client.trim() !== "" && Number(s.amount) > 0);
            if (validSplits.length === 0) {
                alert("Por favor, selecione ao menos um cliente/projeto com valor para o rateio.");
                return;
            }
            const totalSplitAmount = validSplits.reduce((acc, split) => acc + Number(split.amount), 0);
            if (Math.abs(totalSplitAmount - amount) > 0.01) {
                alert(`A soma dos rateios (${totalSplitAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) deve ser igual ao valor total (${amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`);
                return;
            }
            formattedSplits = validSplits.map(s => ({
                client: s.client.trim(),
                amount: Number(s.amount),
                description: (s as any).color ? `${(s as any).color} ${s.description || ''}`.trim() : (s.description || "").trim()
            }));
        }

        if (editingTransaction && onUpdate) {
            const updatePayload: Partial<Transaction> = {
                ...baseSubmitData,
            };
            if (shouldUpdateSplits) {
                updatePayload.costSplits = isCostSplit ? formattedSplits : [];
            }
            onUpdate(editingTransaction.id, updatePayload, shouldUpdateSplits ? applyToAllInstallments : false);
        } else if (type === 'transfer') {
            const transferOut = {
                ...baseSubmitData,
                type: 'expense' as TransactionType,
                subcategory: 'Transferência entre Contas',
                description: form.description || `Transferência para ${destinationInstitution}`,
            };
            const transferIn = {
                ...baseSubmitData,
                type: 'income' as TransactionType,
                financialInstitution: destinationInstitution,
                subcategory: 'Transferência entre Contas',
                description: form.description || `Transferência de ${form.financialInstitution}`,
            };
            onSubmit([transferOut, transferIn]);
        } else {
            const finalCostSplits = isCostSplit ? formattedSplits : [];
            if (isInstallment && Number(installmentsCount) > 1) {
                const count = Number(installmentsCount);
                const installmentValue = installmentMode === 'per_installment'
                    ? amount
                    : Number((amount / count).toFixed(2));
                const transactions = [];

                for (let i = 0; i < count; i++) {
                    const dueDate = new Date(form.dueDate);
                    // Add i months to the due date
                    const newDueDate = addMonths(dueDate, i);
                    const instSplits = finalCostSplits ? finalCostSplits.map(s => ({
                        ...s,
                        amount: installmentMode === 'per_installment' ? s.amount : Number((s.amount / count).toFixed(2))
                    })) : undefined;

                    transactions.push({
                        ...baseSubmitData,
                        amount: installmentValue,
                        description: `${form.description} (${i + 1}/${count})`,
                        dueDate: newDueDate,
                        status: i === 0 ? status : 'pending', // Only first one takes the form status (e.g. paid), others pending
                        paymentDate: i === 0 ? baseSubmitData.paymentDate : undefined,
                        boletoUrl: i === 0 ? baseSubmitData.boletoUrl : undefined,
                        costSplits: instSplits
                    });
                }
                onSubmit(transactions);
            } else if (isRecurring && Number(recurringCount) > 1) {
                const count = Number(recurringCount);
                const transactions = [];

                for (let i = 0; i < count; i++) {
                    const dueDate = new Date(form.dueDate);
                    const newDueDate = addMonths(dueDate, i);

                    const competenceDate = new Date(form.competenceDate);
                    const newCompetenceDate = addMonths(competenceDate, i);

                    transactions.push({
                        ...baseSubmitData,
                        description: `${form.description} - Mês ${i + 1}`,
                        dueDate: newDueDate,
                        competenceDate: newCompetenceDate,
                        status: i === 0 ? status : 'pending', // Apenas o primeiro pode já ser pago, os próximos são contas a pagar
                        paymentDate: i === 0 ? baseSubmitData.paymentDate : undefined,
                        boletoUrl: i === 0 ? baseSubmitData.boletoUrl : undefined,
                        costSplits: finalCostSplits
                    });
                }
                onSubmit(transactions);
            } else if (isSplitPayment) {
                const totalSplitAmount = splits.reduce((acc, split) => acc + Number(split.amount), 0);
                if (Math.abs(totalSplitAmount - amount) > 0.01) {
                    alert(`A soma das partes (${totalSplitAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) deve ser igual ao valor total (${amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`);
                    return;
                }

                const transactions = splits.map((split) => {
                    const ratio = Number(split.amount) / amount;
                    const instSplits = finalCostSplits ? finalCostSplits.map(s => ({ ...s, amount: s.amount * ratio })) : undefined;
                    return {
                        ...baseSubmitData,
                        amount: Number(split.amount),
                        paymentMethod: split.method,
                        financialInstitution: split.institution,
                        description: `${form.description} (${split.method})`,
                        costSplits: instSplits
                    };
                });
                onSubmit(transactions);
            } else if (type === 'income' && isCardSaleWithFee && (parseFloat(cardFeeAmount) || 0) > 0) {
                const feeTotal = Number((parseFloat(cardFeeAmount) || 0).toFixed(2));
                if (feeTotal >= amount) {
                    toast.error("O desconto do cartão deve ser menor que o valor total bruto da venda.");
                    return;
                }
                const pctFormatted = amount > 0 ? ((feeTotal / amount) * 100).toFixed(2).replace('.', ',') : "0";
                const grossIncomeTx: Omit<Transaction, "id"> = {
                    ...baseSubmitData,
                    type: 'income',
                    amount: Number(amount.toFixed(2)),
                    category: category || "Receita com Serviço",
                    subcategory: form.subcategory || "Valor Total",
                    paymentMethod: form.paymentMethod || "Cartão de Crédito",
                    costSplits: [],
                };
                const cardFeeExpenseTx: Omit<Transaction, "id"> = {
                    ...baseSubmitData,
                    type: 'expense',
                    amount: feeTotal,
                    category: "Despesas Financeiras",
                    subcategory: "Taxas de Maquininha de Cartão",
                    paymentMethod: form.paymentMethod || "Cartão de Crédito",
                    contact: form.contact || "Operadora de Cartão",
                    description: `Taxa Maquininha Cartão (${pctFormatted}%) - ${form.description}`,
                    orderService: "",
                    service: "",
                    boletoUrl: "",
                    costSplits: [],
                };
                onSubmit([grossIncomeTx, cardFeeExpenseTx]);
            } else {
                onSubmit({ ...baseSubmitData, costSplits: finalCostSplits });
            }
        }
        onOpenChange(false);
    };

    // Validações visuais
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const isOverdue = !form.paymentDate && form.dueDate && new Date(`${form.dueDate}T00:00:00`) < today;
    const isFuturePayment = form.paymentDate && new Date(`${form.paymentDate}T00:00:00`) > today;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>
                        {editingTransaction ? "Editar Lançamento" : "Novo Lançamento"}
                    </DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-6">

                    <div className="flex gap-4 justify-center py-2 bg-muted/30 rounded-lg">
                        <RadioGroup
                            value={type}
                            onValueChange={(v) => { setType(v as TransactionType | "transfer"); setCategory(""); }}
                            className="flex gap-8"
                        >
                            <div className="flex items-center space-x-2">
                                <RadioGroupItem value="income" id="income" className="text-green-600 border-green-600 data-[state=checked]:bg-green-600 data-[state=checked]:text-white" />
                                <Label htmlFor="income" className="text-green-600 font-semibold cursor-pointer text-lg">Receita</Label>
                            </div>
                            <div className="flex items-center space-x-2">
                                <RadioGroupItem value="expense" id="expense" className="text-red-600 border-red-600 data-[state=checked]:bg-red-600 data-[state=checked]:text-white" />
                                <Label htmlFor="expense" className="text-red-600 font-semibold cursor-pointer text-lg">Despesa</Label>
                            </div>
                            {!editingTransaction && (
                                <div className="flex items-center space-x-2">
                                    <RadioGroupItem value="transfer" id="transfer" className="text-blue-600 border-blue-600 data-[state=checked]:bg-blue-600 data-[state=checked]:text-white" />
                                    <Label htmlFor="transfer" className="text-blue-600 font-semibold cursor-pointer text-lg">Transferência</Label>
                                </div>
                            )}
                        </RadioGroup>
                    </div>

                    {/* Seção 1: Dados Principais */}
                    <div className="grid grid-cols-2 gap-4">
                        <div className="col-span-2">
                            <Label htmlFor="description">Descrição do Lançamento</Label>
                            <Input
                                id="description"
                                value={form.description}
                                onChange={(e) => handleUpdateField("description", e.target.value)}
                                required
                                placeholder={type === 'income' ? "Ex: Venda Cozinha João" : "Ex: Compra MDF Arauco"}
                            />
                        </div>

                        <div className="col-span-2">
                            <Label htmlFor="service">Referente à Ordem de Serviço (Opcional)</Label>
                            <Input
                                id="service"
                                list="os-suggestions"
                                value={form.service}
                                onChange={(e) => handleUpdateField("service", e.target.value)}
                                placeholder="Digite ou selecione uma OS..."
                            />
                            <datalist id="os-suggestions">
                                {serviceOrders.map((os) => (
                                    <option key={os.id} value={`${os.ticketNumber} - ${os.client}${os.action ? ` (${os.action})` : ""}`}>
                                        {os.client} - {os.status}
                                    </option>
                                ))}
                            </datalist>
                        </div>

                        <div className="col-span-2 flex flex-col gap-2">
                            <Label htmlFor="contact">{type === 'income' ? 'Cliente' : 'Fornecedor'}</Label>
                            <Popover open={openClientSelect} onOpenChange={setOpenClientSelect}>
                                <PopoverTrigger asChild>
                                    <Button
                                        variant="outline"
                                        role="combobox"
                                        aria-expanded={openClientSelect}
                                        className="w-full justify-between font-normal"
                                    >
                                        {form.contact
                                            ? clients.find((client) => client.name === form.contact)?.name || form.contact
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
                                                            handleUpdateField("contact", client.name);
                                                            setOpenClientSelect(false);
                                                        }}
                                                    >
                                                        <Check
                                                            className={cn(
                                                                "mr-2 h-4 w-4",
                                                                form.contact === client.name ? "opacity-100" : "opacity-0"
                                                            )}
                                                        />
                                                        {client.name}
                                                    </CommandItem>
                                                ))}
                                            </CommandGroup>
                                        </CommandList>
                                    </Command>
                                </PopoverContent>
                            </Popover>
                        </div>
                    </div>

                    {/* Seção 2: Valores e Datas */}
                    <div className="p-4 border rounded-lg bg-card space-y-4">
                        <div className="flex items-center justify-between">
                            <h4 className="text-sm font-medium text-muted-foreground">Financeiro</h4>
                            <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Valores & Prazos</span>
                        </div>

                        <div className="grid grid-cols-3 gap-4">
                            <div>
                                <Label htmlFor="amount">
                                    {type === 'income' && isCardSaleWithFee ? "Valor Total Bruto (R$)" : "Valor (R$)"}
                                </Label>
                                <Input
                                    id="amount"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={form.amount}
                                    onChange={(e) => handleUpdateField("amount", e.target.value)}
                                    required
                                    placeholder={type === 'income' && isCardSaleWithFee ? "Ex: 10000.00" : "0.00"}
                                    className="font-bold text-lg"
                                />
                            </div>
                            <div>
                                <Label htmlFor="competenceDate">{type === 'income' ? "Data da Venda" : "Data da Compra"}</Label>
                                <Input
                                    id="competenceDate"
                                    type="date"
                                    value={form.competenceDate}
                                    onChange={(e) => handleUpdateField("competenceDate", e.target.value)}
                                    required
                                />
                            </div>
                            <div>
                                <Label htmlFor="dueDate" className="text-primary font-bold">
                                    {type === 'income' ? "Data do Recebimento" : "Data do Pagamento"}
                                </Label>
                                <Input
                                    id="dueDate"
                                    type="date"
                                    value={form.dueDate}
                                    onChange={(e) => handleUpdateField("dueDate", e.target.value)}
                                    required
                                    className={`border-primary/50 ${isOverdue ? "border-red-500 text-red-600 focus-visible:ring-red-500 shadow-[0_0_10px_rgba(244,63,94,0.1)]" : "shadow-[0_0_10px_rgba(99,102,241,0.1)]"}`}
                                />
                                {isOverdue && <span className="text-[10px] text-red-500 font-bold block mt-1">⚠️ Atrasado</span>}
                            </div>
                        </div>

                        {/* Bloco Especial: Venda em Cartão com Valor Bruto + Desconto da Maquininha */}
                        {type === 'income' && !editingTransaction && (
                            <div className={cn(
                                "p-3.5 rounded-xl border transition-all space-y-3",
                                isCardSaleWithFee
                                    ? "bg-amber-500/10 border-amber-500/40 shadow-md"
                                    : "bg-muted/20 border-border/50"
                            )}>
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5">
                                        <div className={cn(
                                            "p-2 rounded-lg",
                                            isCardSaleWithFee ? "bg-amber-500 text-black" : "bg-muted text-muted-foreground"
                                        )}>
                                            <CreditCard className="h-4 w-4" />
                                        </div>
                                        <div>
                                            <Label className="text-xs sm:text-sm font-black cursor-pointer">
                                                Venda em Cartão (Lançar Valor Total + Desconto da Maquininha)
                                            </Label>
                                            <p className="text-[10px] text-muted-foreground">
                                                Lança a venda bruta total na Receita e registra o desconto do cartão nas Despesas Financeiras (seu saldo no banco bate exato com o líquido que caiu na conta!)
                                            </p>
                                        </div>
                                    </div>
                                    <Switch
                                        checked={isCardSaleWithFee}
                                        onCheckedChange={handleToggleCardSaleMode}
                                        disabled={isInstallment || isRecurring || isSplitPayment}
                                        className="data-[state=checked]:bg-amber-500"
                                    />
                                </div>

                                {isCardSaleWithFee && (
                                    <div className="pt-3 border-t border-amber-500/25 space-y-3">
                                        {/* Atalhos rápidos de taxa */}
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[10px] font-bold uppercase text-muted-foreground mr-1">
                                                Atalhos de Taxa:
                                            </span>
                                            {[
                                                { label: "Débito (1,5%)", val: "1.5" },
                                                { label: "Crédito 1x (3,5%)", val: "3.5" },
                                                { label: `10x (${savedTaxa10}%)`, val: String(savedTaxa10) },
                                                { label: `21x (${savedTaxa21}%)`, val: String(savedTaxa21) },
                                            ].map((preset) => (
                                                <button
                                                    key={preset.label}
                                                    type="button"
                                                    onClick={() => handleCardPercentChange(preset.val)}
                                                    className={cn(
                                                        "px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all",
                                                        cardFeePercent === preset.val
                                                            ? "bg-amber-500 text-black border-amber-400"
                                                            : "bg-background/60 text-foreground border-border hover:border-amber-500/40"
                                                    )}
                                                >
                                                    {preset.label}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                            <div className="space-y-1">
                                                <Label className="text-[11px] font-bold text-emerald-500">
                                                    Valor Líquido Recebido (R$)
                                                </Label>
                                                <Input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={cardNetReceived}
                                                    onChange={(e) => handleCardNetReceivedChange(e.target.value)}
                                                    placeholder="O que caiu no Pix/Conta"
                                                    className="font-bold border-emerald-500/40"
                                                />
                                                <span className="text-[9px] text-muted-foreground block">
                                                    Digite o que caiu na conta ou a taxa ao lado
                                                </span>
                                            </div>

                                            <div className="space-y-1">
                                                <Label className="text-[11px] font-bold text-rose-400">
                                                    Desconto do Cartão (R$)
                                                </Label>
                                                <Input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={cardFeeAmount}
                                                    onChange={(e) => handleCardFeeAmountChange(e.target.value)}
                                                    placeholder="Ex: 890.00"
                                                    className="font-bold border-rose-500/35"
                                                />
                                                <span className="text-[9px] text-muted-foreground block">
                                                    Vai p/ Taxas de Maquininha na DRE
                                                </span>
                                            </div>

                                            <div className="space-y-1">
                                                <Label className="text-[11px] font-bold text-amber-400 flex items-center gap-1">
                                                    <Percent className="h-3 w-3" /> Taxa Descontada (%)
                                                </Label>
                                                <Input
                                                    type="number"
                                                    min="0"
                                                    max="99"
                                                    step="0.01"
                                                    value={cardFeePercent}
                                                    onChange={(e) => handleCardPercentChange(e.target.value)}
                                                    placeholder="Ex: 11"
                                                    className="font-bold border-amber-500/35"
                                                />
                                                <span className="text-[9px] text-muted-foreground block">
                                                    Calculada automaticamente
                                                </span>
                                            </div>
                                        </div>

                                        {(parseFloat(form.amount) || 0) > 0 && (parseFloat(cardFeeAmount) || 0) > 0 && (
                                            <div className="p-3 rounded-xl bg-black/30 border border-white/10 grid grid-cols-3 gap-2 text-xs font-mono">
                                                <div>
                                                    <span className="text-[9px] uppercase text-muted-foreground block">(+) Receita Bruta</span>
                                                    <strong className="text-emerald-400">
                                                        {(parseFloat(form.amount) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                                    </strong>
                                                </div>
                                                <div>
                                                    <span className="text-[9px] uppercase text-muted-foreground block">(-) Taxa Cartão ({cardFeePercent || "0"}%)</span>
                                                    <strong className="text-rose-400">
                                                        - {(parseFloat(cardFeeAmount) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                                    </strong>
                                                </div>
                                                <div>
                                                    <span className="text-[9px] uppercase text-amber-300 block">(=) Líquido no Banco</span>
                                                    <strong className="text-white">
                                                        {Math.max(0, (parseFloat(form.amount) || 0) - (parseFloat(cardFeeAmount) || 0)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                                    </strong>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Seção Nova: Parcelamento / Recorrência */}
                    {!editingTransaction && (
                        <div className="grid grid-cols-2 gap-4">
                            <div className={`p-4 border rounded-lg space-y-4 ${isInstallment ? 'bg-primary/5 border-primary/30' : 'bg-muted/20'} ${isRecurring && 'opacity-50 pointer-events-none'}`}>
                                <div className="flex items-center justify-between">
                                    <div className="space-y-0.5">
                                        <Label className="text-sm font-bold">Parcelar (Boleto / Empréstimo)</Label>
                                        <p className="text-[10px] text-muted-foreground mr-2">Dividir valor ou fixar parcelas</p>
                                    </div>
                                    <Switch
                                        checked={isInstallment}
                                        onCheckedChange={setIsInstallment}
                                        disabled={isRecurring}
                                    />
                                </div>
                                {isInstallment && (
                                    <div className="space-y-3 pt-2 border-t">
                                        <div className="flex gap-1 p-1 bg-muted/80 rounded-lg text-xs">
                                            <button
                                                type="button"
                                                onClick={() => setInstallmentMode('total')}
                                                className={`flex-1 py-1 px-2 rounded font-semibold transition-all ${installmentMode === 'total' ? 'bg-background shadow text-primary font-bold' : 'text-muted-foreground hover:text-foreground'}`}
                                            >
                                                Dividir Total
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setInstallmentMode('per_installment')}
                                                className={`flex-1 py-1 px-2 rounded font-semibold transition-all ${installmentMode === 'per_installment' ? 'bg-background shadow text-primary font-bold' : 'text-muted-foreground hover:text-foreground'}`}
                                            >
                                                Valor por Parcela
                                            </button>
                                        </div>

                                        <div className="space-y-1">
                                            <Label htmlFor="installments">Quantidade de Parcelas</Label>
                                            <Input
                                                id="installments"
                                                type="number"
                                                min="2"
                                                max="120"
                                                value={installmentsCount}
                                                onChange={(e) => setInstallmentsCount(e.target.value)}
                                                className="font-semibold"
                                                placeholder="Ex: 36"
                                            />
                                        </div>

                                        <div className="text-[11px] font-bold text-primary p-2 bg-primary/10 rounded-md border border-primary/20">
                                            {installmentMode === 'per_installment' ? (
                                                <span>
                                                    Serão geradas <strong>{installmentsCount} parcelas</strong> de <strong>{form.amount ? Number(form.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0,00'}</strong> cada.
                                                    <br />
                                                    <span className="text-muted-foreground font-normal">
                                                        Total Contratado: {(Number(form.amount || 0) * Number(installmentsCount || 0)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                                    </span>
                                                </span>
                                            ) : (
                                                <span>
                                                    {form.amount && Number(installmentsCount) > 0
                                                        ? `${installmentsCount}x de ${(Number(form.amount) / Number(installmentsCount)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
                                                        : 'R$ 0,00'}
                                                    <br />
                                                    <span className="text-muted-foreground font-normal">
                                                        Total a ser dividido: {form.amount ? Number(form.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0,00'}
                                                    </span>
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className={`p-4 border rounded-lg space-y-4 ${isRecurring ? 'bg-orange-500/10 border-orange-500/30' : 'bg-muted/20'} ${isInstallment && 'opacity-50 pointer-events-none'}`}>
                                <div className="flex items-center justify-between">
                                    <div className="space-y-0.5">
                                        <Label className="text-sm font-bold text-orange-600">Recorrência Mensal</Label>
                                        <p className="text-[10px] text-muted-foreground">Ex: Aluguel, Salário</p>
                                    </div>
                                    <Switch
                                        checked={isRecurring}
                                        onCheckedChange={setIsRecurring}
                                        disabled={isInstallment}
                                        className="data-[state=checked]:bg-orange-500"
                                    />
                                </div>

                                {isRecurring && (
                                    <div className="space-y-2 pt-2 border-t">
                                        <Label htmlFor="recurringCount">Meses a Repetir</Label>
                                        <Input
                                            id="recurringCount"
                                            type="number"
                                            min="2"
                                            max="120"
                                            value={recurringCount}
                                            onChange={(e) => setRecurringCount(e.target.value)}
                                            className="font-semibold"
                                        />
                                        <div className="text-[11px] font-bold text-orange-600 mt-1">
                                            Irá gerar {recurringCount} lançamentos de {form.amount ? Number(form.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0,00'}.
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Seção Split Payment */}
                    {!editingTransaction && (
                        <div className={`p-4 border rounded-lg space-y-4 ${isSplitPayment ? 'bg-indigo-500/10 border-indigo-500/30' : 'bg-muted/20'} ${(isInstallment || isRecurring) && 'opacity-50 pointer-events-none'}`}>
                            <div className="flex items-center justify-between">
                                <div className="space-y-0.5">
                                    <Label className="text-sm font-bold text-indigo-600">Pagamento Dividido</Label>
                                    <p className="text-[10px] text-muted-foreground">Ex: Parte no Dinheiro, parte no Pix</p>
                                </div>
                                <Switch
                                    checked={isSplitPayment}
                                    onCheckedChange={(checked) => {
                                        setIsSplitPayment(checked);
                                        if (checked) {
                                            // Pre-fill first split with total amount
                                            setSplits([
                                                { method: form.paymentMethod || "Dinheiro", amount: form.amount, institution: form.financialInstitution || "Dinheiro" },
                                                { method: "Pix", amount: "", institution: "Banco Itaú" }
                                            ]);
                                        }
                                    }}
                                    disabled={isInstallment || isRecurring}
                                    className="data-[state=checked]:bg-indigo-500"
                                />
                            </div>

                            {isSplitPayment && (
                                <div className="space-y-3 pt-2 border-t">
                                    {splits.map((split, index) => (
                                        <div key={index} className="flex gap-2 items-end bg-white/50 p-2 rounded border border-indigo-100">
                                            <div className="flex-1">
                                                <Label className="text-[10px]">Forma</Label>
                                                <Select
                                                    value={split.method}
                                                    onValueChange={(v) => {
                                                        const newSplits = [...splits];
                                                        newSplits[index].method = v;
                                                        setSplits(newSplits);
                                                    }}
                                                >
                                                    <SelectTrigger className="h-8 text-xs">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {PAYMENT_METHODS.map((method) => (
                                                            <SelectItem key={method} value={method}>{method}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="flex-1">
                                                <Label className="text-[10px]">Instituição</Label>
                                                <Select
                                                    value={split.institution}
                                                    onValueChange={(v) => {
                                                        const newSplits = [...splits];
                                                        newSplits[index].institution = v;
                                                        setSplits(newSplits);
                                                    }}
                                                >
                                                    <SelectTrigger className="h-8 text-xs">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {FINANCIAL_INSTITUTIONS.map((inst) => (
                                                            <SelectItem key={inst} value={inst}>{inst}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="w-24">
                                                <Label className="text-[10px]">Valor (R$)</Label>
                                                <Input
                                                    type="number"
                                                    value={split.amount}
                                                    onChange={(e) => {
                                                        const newSplits = [...splits];
                                                        newSplits[index].amount = e.target.value;
                                                        setSplits(newSplits);
                                                    }}
                                                    className="h-8 text-xs font-bold"
                                                    placeholder="0,00"
                                                />
                                            </div>
                                            {splits.length > 2 && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-8 w-8 text-red-500"
                                                    onClick={() => {
                                                        setSplits(splits.filter((_, i) => i !== index));
                                                    }}
                                                >
                                                    <X className="h-4 w-4" />
                                                </Button>
                                            )}
                                        </div>
                                    ))}
                                    <div className="flex justify-between items-center pt-1">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-7 text-[10px] border-indigo-200 text-indigo-600"
                                            onClick={() => setSplits([...splits, { method: "Pix", amount: "", institution: "Banco Itaú" }])}
                                        >
                                            + Adicionar Forma
                                        </Button>
                                        <div className={`text-[11px] font-bold ${Math.abs(splits.reduce((acc, s) => acc + Number(s.amount), 0) - Number(form.amount)) < 0.01 ? 'text-green-600' : 'text-red-600'}`}>
                                            Total: {splits.reduce((acc, s) => acc + Number(s.amount), 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} / {Number(form.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Seção Cost Split (Rateio por Cliente - Next Gen) */}
                    {type === 'expense' && (
                        <div className={`p-4 border rounded-2xl transition-all duration-300 ${isCostSplit ? 'bg-emerald-500/[0.04] border-emerald-500/30 shadow-sm' : 'bg-muted/20 border-border/50'}`}>
                            <div className="flex items-center justify-between">
                                <div className="space-y-0.5">
                                    <Label className="text-xs font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                        Dividir Custo entre Clientes
                                    </Label>
                                    <p className="text-[10px] text-muted-foreground font-medium">Ratear o valor dessa nota para múltiplos projetos</p>
                                </div>
                                <Switch
                                    checked={isCostSplit}
                                    onCheckedChange={(checked) => {
                                        setCostSplitsDirty(true);
                                        setIsCostSplit(checked);
                                        if (checked) {
                                            setCostSplits([
                                                { client: "", amount: form.amount || "", description: "Rateio 1", color: "🔴" },
                                                { client: "", amount: "", description: "Rateio 2", color: "🟢" }
                                            ]);
                                        } else if (hadOriginalCostSplits) {
                                            setApplyToAllInstallments(false);
                                        }
                                    }}
                                    className="data-[state=checked]:bg-emerald-500"
                                />
                            </div>

                            {!isCostSplit && hadOriginalCostSplits && costSplitsDirty && installmentInfo && (
                                <div className="mt-3 flex items-center justify-between p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                                    <div className="space-y-0.5 pr-2">
                                        <div className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                                            <Layers className="h-3.5 w-3.5 text-amber-500" />
                                            Remover rateio de todas as {installmentInfo.total} parcelas?
                                        </div>
                                        <p className="text-[11px] text-muted-foreground">
                                            Desativado por segurança para não apagar o rateio das outras parcelas por engano.
                                        </p>
                                    </div>
                                    <Switch
                                        checked={applyToAllInstallments}
                                        onCheckedChange={setApplyToAllInstallments}
                                        className="data-[state=checked]:bg-amber-600"
                                    />
                                </div>
                            )}

                            {isCostSplit && (
                                <div className="mt-4 pt-3 border-t border-border/50 space-y-3">
                                    {installmentInfo && (
                                        <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                                            <div className="space-y-0.5 pr-2">
                                                <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                                    <Layers className="h-3.5 w-3.5 text-emerald-600" />
                                                    Aplicar divisão a todas as {installmentInfo.total} parcelas no boleto
                                                </div>
                                                <p className="text-[11px] text-muted-foreground">
                                                    Esta é a parcela {installmentInfo.current}/{installmentInfo.total}. Com esta opção ativa, o rateio deste material entrará em todas as {installmentInfo.total} parcelas nos Gastos por Serviço.
                                                </p>
                                            </div>
                                            <Switch
                                                checked={applyToAllInstallments}
                                                onCheckedChange={setApplyToAllInstallments}
                                                className="data-[state=checked]:bg-emerald-600"
                                            />
                                        </div>
                                    )}
                                    <NextGenCostSplitter
                                        totalInvoiceAmount={Number(form.amount) || 0}
                                        serviceOrders={serviceOrders}
                                        costSplits={costSplits}
                                        onChange={(updatedSplits) => {
                                            setCostSplitsDirty(true);
                                            setCostSplits(updatedSplits);
                                        }}
                                    />
                                </div>
                            )}
                        </div>
                    )}

                    {/* Seção 3: Detalhes de Pagamento */}
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <Label htmlFor="paymentDate">Data de Efetivação</Label>
                            <Input
                                id="paymentDate"
                                type="date"
                                value={form.paymentDate}
                                onChange={(e) => handleUpdateField("paymentDate", e.target.value)}
                                className={isFuturePayment ? "border-amber-500 text-amber-600 focus-visible:ring-amber-500" : ""}
                            />
                            {isFuturePayment ? (
                                <span className="text-[10px] text-amber-500 font-bold block mt-1">⚠️ Data no futuro</span>
                            ) : (
                                <p className="text-[10px] text-muted-foreground mt-1">Preencher para alterar para concluído</p>
                            )}
                        </div>
                        <div>
                            <Label>Status</Label>
                            <Select value={status} onValueChange={(v) => setStatus(v as TransactionStatus)} disabled={!!form.paymentDate}>
                                <SelectTrigger className={status === 'paid' ? 'bg-green-50 text-green-700 border-green-200 font-semibold' : ''}>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="paid">Concluído</SelectItem>
                                    <SelectItem value="pending">Pendente</SelectItem>
                                </SelectContent>
                            </Select>
                            {form.paymentDate && <span className="text-[10px] text-green-600 mt-1 block font-medium">Status automático via Efetivação</span>}
                        </div>
                    </div>

                    {/* Seção 4: Classificação */}
                    <div className="grid grid-cols-2 gap-4">
                        {type !== 'transfer' && (
                            <>
                                <div>
                                    <Label>Categoria</Label>
                                    <Select value={category} onValueChange={setCategory} required>
                                        <SelectTrigger>
                                            <SelectValue placeholder="Selecione" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {(() => {
                                                const activeList = ACTIVE_CATEGORIES[type as keyof typeof ACTIVE_CATEGORIES] || [];
                                                // Se estiver editando e a categoria antiga for legada, adiciona para não perder visualização
                                                const listToRender = (category && !activeList.includes(category))
                                                    ? [...activeList, category]
                                                    : activeList;

                                                return listToRender.map((cat) => {
                                                    const isLegacy = LEGACY_CATEGORIES.expense.includes(cat) || LEGACY_CATEGORIES.income.includes(cat);
                                                    return (
                                                        <SelectItem key={cat} value={cat}>
                                                            {cat} {isLegacy ? "(Histórico)" : ""}
                                                        </SelectItem>
                                                    );
                                                });
                                            })()}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div>
                                    <Label htmlFor="subcategory">Subcategoria</Label>
                                    {(() => {
                                        const baseSubcategories = SUBCATEGORIES[category] || [];
                                        const subcategoriesList = (form.subcategory && !baseSubcategories.includes(form.subcategory))
                                            ? [...baseSubcategories, form.subcategory]
                                            : baseSubcategories;

                                        return subcategoriesList.length > 0 ? (
                                            <Select
                                                value={form.subcategory}
                                                onValueChange={(v) => handleUpdateField("subcategory", v)}
                                            >
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Selecione" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {subcategoriesList.map((sub) => (
                                                        <SelectItem key={sub} value={sub}>{sub}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        ) : (
                                            <Input
                                                id="subcategory"
                                                value={form.subcategory}
                                                onChange={(e) => handleUpdateField("subcategory", e.target.value)}
                                                placeholder="Especifique melhor"
                                            />
                                        );
                                    })()}
                                </div>
                            </>
                        )}

                        {category === 'Empréstimos e Financiamentos' && (
                            <div className="col-span-2 p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-700 dark:text-blue-300 text-xs flex items-start gap-2.5">
                                <span className="text-base leading-none">💡</span>
                                <div className="space-y-1">
                                    {type === 'income' ? (
                                        <p>
                                            <strong>Entrada do Empréstimo (Pronampe):</strong> O valor recebido entrará no saldo do seu banco (ex: Itaú) e no fluxo de caixa real, sem ser somado como faturamento de vendas ou serviços na DRE.
                                        </p>
                                    ) : (
                                        <p>
                                            <strong>Parcelas do Empréstimo:</strong> Classificado como despesa financeira. Use a opção <strong>"Parcelar"</strong> acima para gerar todas as parcelas mensais (ex: 36x) automaticamente!
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                        <div>
                            <Label htmlFor="financialInstitution">{type === 'transfer' ? 'Instituição de Origem' : 'Instituição Financeira'}</Label>
                            <Select
                                value={form.financialInstitution}
                                onValueChange={(v) => handleUpdateField("financialInstitution", v)}
                                disabled={isSplitPayment}
                                required={!isSplitPayment}
                            >
                                <SelectTrigger className={isSplitPayment ? "bg-muted text-muted-foreground" : ""}>
                                    <SelectValue placeholder={isSplitPayment ? "Definido no Split" : "Selecione"} />
                                </SelectTrigger>
                                <SelectContent>
                                    {FINANCIAL_INSTITUTIONS.map((inst) => (
                                        <SelectItem key={inst} value={inst}>{inst}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        {type === 'transfer' && (
                            <div>
                                <Label htmlFor="destinationInstitution">Instituição de Destino</Label>
                                <Select
                                    value={destinationInstitution}
                                    onValueChange={setDestinationInstitution}
                                    required={type === 'transfer'}
                                >
                                    <SelectTrigger>
                                        <SelectValue placeholder="Selecione" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {FINANCIAL_INSTITUTIONS.map((inst) => (
                                            <SelectItem key={inst} value={inst}>{inst}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        <div>
                            <Label>Forma de Pagamento</Label>
                            <Select 
                                value={form.paymentMethod} 
                                onValueChange={(v) => handleUpdateField("paymentMethod", v)} 
                                required={!isSplitPayment}
                                disabled={isSplitPayment}
                            >
                                <SelectTrigger className={isSplitPayment ? "bg-muted text-muted-foreground" : ""}>
                                    <SelectValue placeholder={isSplitPayment ? "Definido no Split" : "Selecione"} />
                                </SelectTrigger>
                                <SelectContent>
                                    {PAYMENT_METHODS.map((method) => (
                                        <SelectItem key={method} value={method}>{method}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div>
                        <Label htmlFor="invoiceNumber">Nota Fiscal / Documento</Label>
                        <Input
                            id="invoiceNumber"
                            value={form.invoiceNumber}
                            onChange={(e) => handleUpdateField("invoiceNumber", e.target.value)}
                            placeholder="Nº da Nota ou Recibo"
                        />
                    </div>

                    <div className="p-4 border rounded-lg bg-blue-50/50 space-y-4">
                        <div className="flex items-center gap-2 text-blue-700">
                            <FileImage className="h-5 w-5" />
                            <h4 className="font-semibold">Imagem do Boleto</h4>
                        </div>

                        {form.boletoUrl ? (
                            <div className="flex items-center justify-between p-2 bg-white rounded border border-blue-200">
                                <div className="flex items-center gap-2 overflow-hidden">
                                    <FileImage className="h-4 w-4 text-blue-500 shrink-0" />
                                    <span className="text-xs text-blue-600 truncate max-w-[200px]">Boleto anexado</span>
                                </div>
                                <div className="flex gap-2">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                        onClick={() => window.open(form.boletoUrl, '_blank')}
                                    >
                                        Ver
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-8 text-red-600 hover:text-red-700 hover:bg-red-50"
                                        onClick={() => handleUpdateField("boletoUrl", "")}
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-2">
                                <Label htmlFor="boleto-upload" className="cursor-pointer">
                                    <div className="flex flex-col items-center justify-center py-4 border-2 border-dashed border-blue-200 rounded-lg hover:bg-blue-100/50 transition-colors">
                                        {isUploading ? (
                                            <div className="flex items-center gap-2">
                                                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                                                <span className="text-sm text-blue-600">Enviando...</span>
                                            </div>
                                        ) : (
                                            <>
                                                <Upload className="h-6 w-6 text-blue-400 mb-1" />
                                                <span className="text-sm text-blue-600">Clique para anexar imagem o boleto</span>
                                                <span className="text-[10px] text-blue-400">PDF, JPG, PNG</span>
                                            </>
                                        )}
                                    </div>
                                    <Input
                                        id="boleto-upload"
                                        type="file"
                                        className="hidden"
                                        accept="image/*,.pdf"
                                        onChange={handleFileUpload}
                                        disabled={isUploading}
                                    />
                                </Label>
                                <div className="flex gap-2 items-center">
                                    <span className="text-[10px] text-muted-foreground">Ou cole o link:</span>
                                    <Input
                                        className="h-7 text-xs"
                                        placeholder="https://..."
                                        value={form.boletoUrl}
                                        onChange={(e) => handleUpdateField("boletoUrl", e.target.value)}
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="flex justify-end gap-2 pt-4">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => onOpenChange(false)}
                        >
                            Cancelar
                        </Button>
                        <Button type="submit">
                            {editingTransaction ? "Salvar" : "Adicionar"}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
};

export default TransactionFormDialog;
