import { supabase } from "@/lib/supabase";
import { ServiceOrder, DefaultServiceStatus } from "@/types/serviceOrder";

const LOCAL_PHONES_KEY = "bjl_os_client_phones_v1";
const CLOUD_PHONES_KEY = "os_client_phones_map";

export type OSClientPhoneMap = Record<string, string>;

/**
 * Extrai apenas os dígitos do telefone, removendo o DDI 55 caso tenha 12 ou 13 dígitos.
 */
export function normalizePhoneDigits(phone?: string | null): string {
    if (!phone) return "";
    const digits = String(phone).replace(/\D/g, "");
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
        return digits.slice(2);
    }
    return digits;
}

/**
 * Formata um número de celular brasileiro para exibição amigável: (22) 99703-9852
 */
export function formatPhoneBR(phone?: string | null): string {
    const d = normalizePhoneDigits(phone);
    if (d.length === 11) {
        return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    }
    if (d.length === 10) {
        return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    }
    return phone || "";
}

/**
 * Mascara o telefone para exibir apenas os últimos 4 dígitos com segurança: (••) •••••-9852
 */
export function maskPhoneBR(phone?: string | null): string {
    const d = normalizePhoneDigits(phone);
    if (d.length >= 4) {
        return `(••) •••••-${d.slice(-4)}`;
    }
    return "(••) •••••-••••";
}

/**
 * Compara o celular digitado pelo cliente com o celular cadastrado na OS/Cliente.
 * Exige pelo menos 8 dígitos para evitar qualquer acesso indevido.
 */
export function phonesMatch(inputPhone?: string | null, registeredPhone?: string | null): boolean {
    const input = normalizePhoneDigits(inputPhone);
    const reg = normalizePhoneDigits(registeredPhone);

    // Segurança: ambos precisam ter pelo menos 8 dígitos reais
    if (input.length < 8 || reg.length < 8) return false;

    if (input === reg) return true;

    // Se ambos têm DDD (10 ou 11 dígitos), verifica se o DDD é igual e os últimos 8 dígitos batem (caso falte o 9º dígito em algum cadastro antigo)
    if (input.length >= 10 && reg.length >= 10) {
        const inputDDD = input.slice(0, 2);
        const regDDD = reg.slice(0, 2);
        if (inputDDD === regDDD && input.slice(-8) === reg.slice(-8)) {
            return true;
        }
        return false;
    }

    // Se o cadastro antigo no banco estava sem DDD (apenas 8 ou 9 dígitos) e o cliente digitou com ou sem DDD
    if (reg.length <= 9 && input.slice(-8) === reg.slice(-8)) {
        return true;
    }

    return false;
}

export function readLocalOSPhonesMap(): OSClientPhoneMap {
    try {
        const raw = localStorage.getItem(LOCAL_PHONES_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

export async function fetchCloudOSPhonesMap(): Promise<OSClientPhoneMap> {
    const localMap = readLocalOSPhonesMap();
    try {
        const { data, error } = await supabase
            .from("api_settings")
            .select("key_value")
            .eq("key_name", CLOUD_PHONES_KEY)
            .maybeSingle();

        if (!error && data?.key_value) {
            const cloudMap = JSON.parse(data.key_value);
            if (cloudMap && typeof cloudMap === "object") {
                const merged = { ...cloudMap, ...localMap };
                try {
                    localStorage.setItem(LOCAL_PHONES_KEY, JSON.stringify(merged));
                } catch {
                    // ignore
                }
                return merged;
            }
        }
    } catch (e) {
        console.warn("Aviso ao carregar mapa de celulares das OS:", e);
    }
    return localMap;
}

export async function saveOSClientPhone(
    orderId?: string | null,
    ticketNumber?: string | null,
    clientName?: string | null,
    clientId?: string | null,
    phone?: string | null
): Promise<void> {
    const clean = (phone || "").trim();
    if (!clean) return;

    const currentMap = await fetchCloudOSPhonesMap();
    const nextMap: OSClientPhoneMap = { ...currentMap };

    if (orderId) nextMap[`id:${orderId}`] = clean;
    if (ticketNumber) nextMap[`ticket:${ticketNumber.trim().toLowerCase()}`] = clean;
    if (clientName) nextMap[`client:${clientName.trim().toLowerCase()}`] = clean;

    try {
        localStorage.setItem(LOCAL_PHONES_KEY, JSON.stringify(nextMap));
    } catch {
        // ignore
    }

    // 1. Salva no api_settings do Supabase para sincronizar com o Portal do Cliente em qualquer celular
    try {
        await supabase.from("api_settings").upsert(
            [
                {
                    key_name: CLOUD_PHONES_KEY,
                    key_value: JSON.stringify(nextMap),
                    description: "Mapa de celulares vinculados às Ordens de Serviço para o Portal do Cliente",
                    updated_at: new Date().toISOString(),
                },
            ],
            { onConflict: "key_name" }
        );
    } catch (err) {
        console.warn("Aviso ao salvar telefone no api_settings:", err);
    }

    // 2. Atualiza também na tabela clients se houver clientId ou nome correspondente
    try {
        if (clientId) {
            await supabase.from("clients").update({ phone: clean }).eq("id", clientId);
        } else if (clientName && clientName.trim()) {
            const { data: existingClient } = await supabase
                .from("clients")
                .select("id")
                .ilike("name", clientName.trim())
                .maybeSingle();

            if (existingClient?.id) {
                await supabase.from("clients").update({ phone: clean }).eq("id", existingClient.id);
            }
        }
    } catch (err) {
        console.warn("Aviso ao sincronizar telefone na tabela clients:", err);
    }
}

export function resolvePhoneFromMap(
    map: OSClientPhoneMap,
    order: { id?: string; ticketNumber?: string; client?: string; clientPhone?: string }
): string {
    if (order.clientPhone && normalizePhoneDigits(order.clientPhone).length >= 8) {
        return order.clientPhone;
    }
    if (order.id && map[`id:${order.id}`]) {
        return map[`id:${order.id}`];
    }
    if (order.ticketNumber && map[`ticket:${order.ticketNumber.trim().toLowerCase()}`]) {
        return map[`ticket:${order.ticketNumber.trim().toLowerCase()}`];
    }
    if (order.client && map[`client:${order.client.trim().toLowerCase()}`]) {
        return map[`client:${order.client.trim().toLowerCase()}`];
    }
    return order.clientPhone || "";
}

export function buildClientPortalUrl(ticketNumber?: string): string {
    const base = typeof window !== "undefined" ? window.location.origin : "";
    if (ticketNumber && ticketNumber.trim()) {
        return `${base}/portal-cliente?os=${encodeURIComponent(ticketNumber.trim())}`;
    }
    return `${base}/portal-cliente`;
}

/**
 * Descrições amigáveis para o cliente entender o que está acontecendo em cada etapa da marcenaria
 */
export const STAGE_CLIENT_DESCRIPTIONS: Record<string, { title: string; description: string; badge: string }> = {
    "A Definir": {
        title: "Pedido Recebido & Programação",
        description: "Seu projeto foi registrado e está sendo programado no cronograma oficial da nossa marcenaria.",
        badge: "Planejamento",
    },
    "Plano de corte": {
        title: "Engenharia & Plano de Corte",
        description: "Nossa equipe técnica está detalhando milimetricamente cada peça, chapas de MDF e ferragens do seu projeto.",
        badge: "Engenharia Técnica",
    },
    "Aguardando material": {
        title: "Aguardando Chegada de Materiais",
        description: "Os materiais, chapas de MDF e ferragens do seu projeto já foram solicitados e estamos aguardando o recebimento na fábrica.",
        badge: "Suprimentos",
    },
    "Pronto para produção": {
        title: "Materiais Conferidos • Pronto para Produção",
        description: "Chapas e ferragens conferidas em nossa oficina! Seu projeto já está posicionado para entrar nas máquinas de corte.",
        badge: "Preparação Fabril",
    },
    "Corte da caixa": {
        title: "Corte Industrial das Caixas (MDF)",
        description: "Suas chapas de MDF estão sendo cortadas com precisão milimétrica na esquadrejadeira para formar a estrutura dos móveis.",
        badge: "Em Produção • Corte",
    },
    "Fita": {
        title: "Aplicação de Fita de Borda & Acabamento",
        description: "Estamos aplicando e filetando as fitas de borda nas peças, garantindo proteção contra umidade e acabamento fino.",
        badge: "Em Produção • Fitagem",
    },
    "Montagem das caixas": {
        title: "Usinagem & Pré-Montagem na Fábrica",
        description: "Nossos marceneiros estão realizando a furação, usinagem de ferragens e pré-montagem dos módulos na bancada.",
        badge: "Em Produção • Bancada",
    },
    "Corte das portas + Tamponados": {
        title: "Corte das Portas, Frentes & Tamponados",
        description: "Estamos produzindo as frentes externas, portas e painéis tamponados que dão o design e acabamento nobre ao seu móvel.",
        badge: "Acabamento Externo",
    },
    "Colocação dos tamponados": {
        title: "Ajuste Fino de Portas & Tamponamentos",
        description: "Fase de montagem e alinhamento dos tamponamentos, dobradiças com amortecedor e conferência estética na fábrica.",
        badge: "Acabamento Fino",
    },
    "Embalagem": {
        title: "Controle de Qualidade & Embalagem",
        description: "Seus móveis passaram pela inspeção de qualidade na marcenaria e estão sendo limpos e protegidos para o transporte.",
        badge: "Qualidade & Proteção",
    },
    "Pronto para entrega": {
        title: "Fabricação Concluída • Pronto para Entrega",
        description: "Tudo pronto na fábrica! Seus móveis estão 100% fabricados e embalados aguardando o embarque para o seu endereço.",
        badge: "Expedição",
    },
    "Instalação": {
        title: "Entrega & Montagem no Local",
        description: "Nossa equipe técnica está realizando a instalação, nivelamento, fixação e regulagem fina dos móveis no seu ambiente!",
        badge: "Instalação em Campo",
    },
    "Entregue e Finalizado": {
        title: "Projeto Entregue & Finalizado",
        description: "Seus móveis planejados foram entregues e instalados com sucesso! Muito obrigado por confiar na BJL Planejados.",
        badge: "Concluído",
    },
};

export function getClientStageInfo(stageName: DefaultServiceStatus | string) {
    const exact = STAGE_CLIENT_DESCRIPTIONS[stageName];
    if (exact) return exact;

    const foundKey = Object.keys(STAGE_CLIENT_DESCRIPTIONS).find(
        (k) => k.toLowerCase() === (stageName || "").toLowerCase()
    );
    if (foundKey) return STAGE_CLIENT_DESCRIPTIONS[foundKey];

    return {
        title: stageName || "Em Produção",
        description: `Seu projeto encontra-se atualmente na etapa especializada de "${stageName}" sob cuidados da nossa equipe.`,
        badge: "Etapa Especial",
    };
}
