import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Calculator,
  Calendar,
  CreditCard,
  Settings,
  Smile,
  User,
  Search,
  TrendingUp,
  Users,
  DollarSign,
  ClipboardList,
  Package,
  FileText,
  CheckSquare,
  Plus,
  Sparkles,
  Zap,
  Ruler
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useSales } from "@/hooks/useSales";
import { useClients } from "@/hooks/useClients";

function CommandDynamicResults({
  runCommand,
  navigate,
}: {
  runCommand: (cmd: () => void) => void;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const { sales } = useSales();
  const { clients } = useClients();

  return (
    <>
      {sales.length > 0 && (
        <CommandGroup heading="Vendas Recentes">
          {sales.slice(0, 4).map((sale) => (
            <CommandItem
              key={sale.id}
              onSelect={() => runCommand(() => navigate(`/admin`))}
            >
              <FileText className="mr-2.5 h-4 w-4 text-amber-500" />
              <div className="flex flex-col">
                <span className="text-luxury font-bold">{sale.clientName}</span>
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider">{sale.product}</span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      )}

      {clients.length > 0 && (
        <>
          <CommandSeparator className="my-2 bg-white/10" />
          <CommandGroup heading="Clientes Cadastrados">
            {clients.filter(c => c.type === 'cliente').slice(0, 4).map((client) => (
              <CommandItem
                key={client.id}
                onSelect={() => runCommand(() => navigate(`/admin/clientes`))}
              >
                <User className="mr-2.5 h-4 w-4 text-cyan-500" />
                <span className="text-luxury font-medium">{client.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </>
      )}
    </>
  );
}

export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((open) => !open);
      }
    };

    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  const runCommand = (command: () => void) => {
    setOpen(false);
    command();
  };

  if (!open) return null;

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Digite um comando ou pesquise (ex: Vendas, Orçamentos, Clientes)..." className="text-luxury font-display" />
      <CommandList className="luxury-shadow max-h-[400px]">
        <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
          Nenhum resultado encontrado.
        </CommandEmpty>

        <CommandGroup heading="Ações Rápidas Executivas">
          <CommandItem onSelect={() => runCommand(() => window.dispatchEvent(new CustomEvent("open-bjl-quick-launch")))}>
            <Zap className="mr-2.5 h-4 w-4 text-emerald-400" />
            <span className="text-luxury font-bold">Lançamento Rápido Financeiro (IA)</span>
            <CommandShortcut className="text-[10px] font-mono text-emerald-400 font-bold">⌘⇧L</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin"))}>
            <Zap className="mr-2.5 h-4 w-4 text-primary" />
            <span className="text-luxury font-bold">Nova Venda / Negociação</span>
            <CommandShortcut className="text-[10px] font-mono text-primary font-bold">NV</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/medicao"))}>
            <Ruler className="mr-2.5 h-4 w-4 text-amber-400" />
            <span className="text-luxury font-bold">Medição Inteligente Tablet IA</span>
            <CommandShortcut className="text-[10px] font-mono text-amber-400 font-bold">MED</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/orcamento"))}>
            <Plus className="mr-2.5 h-4 w-4 text-amber-400" />
            <span className="text-luxury font-bold">Novo Orçamento & Projeto</span>
            <CommandShortcut className="text-[10px] font-mono text-amber-400 font-bold">ORC</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/tarefas"))}>
            <CheckSquare className="mr-2.5 h-4 w-4 text-emerald-400" />
            <span className="text-luxury font-bold">Nova Tarefa de Produção</span>
            <CommandShortcut className="text-[10px] font-mono text-emerald-400 font-bold">TAR</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/financeiro"))}>
            <DollarSign className="mr-2.5 h-4 w-4 text-emerald-500" />
            <span className="text-luxury font-bold">Novo Lançamento Financeiro</span>
            <CommandShortcut className="text-[10px] font-mono text-emerald-500 font-bold">FIN</CommandShortcut>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator className="my-2 bg-white/10" />
        
        <CommandGroup heading="Navegação Central">
          <CommandItem onSelect={() => runCommand(() => navigate("/admin"))}>
            <TrendingUp className="mr-2.5 h-4 w-4 text-amber-500" />
            <span className="text-luxury font-bold">CRM Dashboard</span>
            <CommandShortcut className="text-[10px] font-mono opacity-70">⌘1</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/medicao"))}>
            <Ruler className="mr-2.5 h-4 w-4 text-amber-400" />
            <span className="text-luxury font-bold">Medição Inteligente Tablet IA</span>
            <CommandShortcut className="text-[10px] font-mono text-amber-400 font-bold">MED</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/orcamento"))}>
            <Calculator className="mr-2.5 h-4 w-4 text-amber-400" />
            <span className="text-luxury font-bold">Orçamentos & Materiais</span>
            <CommandShortcut className="text-[10px] font-mono opacity-70">⌘2</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/clientes"))}>
            <Users className="mr-2.5 h-4 w-4 text-cyan-400" />
            <span className="text-luxury font-bold">Clientes e Fornecedores</span>
            <CommandShortcut className="text-[10px] font-mono opacity-70">⌘3</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/financeiro"))}>
            <DollarSign className="mr-2.5 h-4 w-4 text-emerald-400" />
            <span className="text-luxury font-bold">Financeiro & Conciliação</span>
            <CommandShortcut className="text-[10px] font-mono opacity-70">⌘4</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/ordem-servico"))}>
            <ClipboardList className="mr-2.5 h-4 w-4 text-purple-400" />
            <span className="text-luxury font-bold">Ordens de Serviço</span>
            <CommandShortcut className="text-[10px] font-mono opacity-70">⌘5</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/estoque"))}>
            <Package className="mr-2.5 h-4 w-4 text-blue-400" />
            <span className="text-luxury font-bold">Estoque de Chapas & Insumos</span>
            <CommandShortcut className="text-[10px] font-mono opacity-70">⌘6</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => navigate("/admin/tarefas"))}>
            <CheckSquare className="mr-2.5 h-4 w-4 text-emerald-500" />
            <span className="text-luxury font-bold">Kanban de Tarefas & Fábrica</span>
            <CommandShortcut className="text-[10px] font-mono opacity-70">⌘7</CommandShortcut>
          </CommandItem>
        </CommandGroup>
        
        <CommandSeparator className="my-2 bg-white/10" />
        <CommandDynamicResults runCommand={runCommand} navigate={navigate} />
      </CommandList>
    </CommandDialog>
  );
}
