// Supabase Edge Function: gemini-proxy
// Executa análises e estimativas via Gemini 2.5 Flash de forma segura no servidor.
// Protege a chave de API (GEMINI_API_KEY) armazenada nos Secrets do Supabase.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return new Response(
        JSON.stringify({ 
          error: "GEMINI_API_KEY não configurada nos Secrets do Supabase. Adicione a chave no painel do Supabase." 
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { action, payload } = await req.json();

    if (action === "estimate-materials") {
      const { base64DataUrl, catalog } = payload;
      const match = base64DataUrl?.match(/^data:(image\/[a-zA-Z0-9.-]+);base64,(.+)$/);
      if (!match) {
        return new Response(
          JSON.stringify({ error: "Formato de imagem inválido." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const mimeType = match[1];
      const base64Data = match[2];

      const catalogPromptList = (catalog || []).map((m: any) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        unit: m.unit,
        price: m.unit_price,
      }));

      const systemInstruction = `Você é um engenheiro de valor e mestre marceneiro especialista da BJL Planejados.
Seu trabalho é analisar o desenho técnico, render 3D ou croqui de um projeto de marcenaria enviado pelo usuário.
Você deve identificar os módulos de móveis presentes (como balcões de pia, armários aéreos, torres de eletros, nichos, gaveteiros), estimar as dimensões do projeto e calcular os materiais exatos do nosso catálogo necessários para fabricar este projeto.

Aqui está o nosso CATÁLOGO DE MATERIAIS disponíveis (com seus respectivos IDs e unidades de medida):
${JSON.stringify(catalogPromptList, null, 2)}

Regras de estimativa:
1. Para cada chapa de MDF, lembre-se de que uma chapa padrão tem 2,75m x 1,84m (aprox. 5m²). Analise a área de painéis do móvel (laterais, portas, tamponamento de 18mm, divisórias internas de 15mm, fundos de 6mm).
2. Lembre-se de estimar fitas de borda correspondentes (normalmente 22mm para chapas de 15mm/18mm, 35mm ou 45mm para tampos engrossados).
3. Estime ferragens coerentes (corrediças, dobradiças, pistões, fixação, adesivos).
4. Dias de Produção: Estime quantos dias úteis (dias de trabalho de 1 marceneiro) este projeto levará para ser fabricado e montado.

Você DEVE retornar a resposta EXATAMENTE no formato JSON especificado.`;

      const prompt = `Analise este projeto de marcenaria de alto padrão. Identifique o tipo de ambiente, descreva sucintamente a sua lógica de cálculo de materiais no campo 'reasoning' (justificativa clara em português para o marceneiro), e liste cada material necessário mapeado com seu ID exato do catálogo e a quantidade correspondente. Estime também os dias necessários para produção.`;

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: `${systemInstruction}\n\n${prompt}` },
                  { inlineData: { mimeType, data: base64Data } },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: {
                type: "OBJECT",
                properties: {
                  reasoning: { type: "STRING" },
                  days_estimated: { type: "INTEGER" },
                  items: {
                    type: "ARRAY",
                    items: {
                      type: "OBJECT",
                      properties: {
                        id: { type: "STRING" },
                        qty: { type: "NUMBER" },
                      },
                      required: ["id", "qty"],
                    },
                  },
                },
                required: ["items", "reasoning", "days_estimated"],
              },
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return new Response(
          JSON.stringify({ error: errorData?.error?.message || `Erro Gemini HTTP ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const result = await response.json();
      const textContent = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      const parsedResult = JSON.parse(textContent || "{}");

      return new Response(
        JSON.stringify({ data: parsedResult }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "analyze-finance") {
      const { year, dreData, detailedExpenses } = payload;
      const financePrompt = `Analise os dados financeiros da BJL Planejados para o ano de ${year}:
Resumo Executivo DRE:
- Receita Bruta: ${dreData.grossRevenue}
- Impostos: ${dreData.taxes}
- Receita Líquida: ${dreData.netRevenue}
- Custos Variáveis (MDF/Insumos): ${dreData.variableCosts}
- Margem de Contribuição: ${dreData.contributionMargin}
- Despesas Fixas (Operacionais/Pessoal): ${dreData.fixedExpenses}
- Resultado Líquido: ${dreData.netResult}

Detalhamento de Gastos por Categoria:
${JSON.stringify((detailedExpenses || []).map((cat: any) => ({ category: cat.category, type: cat.type, total: cat.total })), null, 2)}
`;

      const systemInstruction = `Você é um Consultor Financeiro e CFO Executivo de alto padrão especializado em marcenarias de luxo e empresas de móveis planejados de alto valor.
Seu trabalho é fornecer análises críticas de saúde de caixa, conselhos estratégicos para melhorar a lucratividade, otimizar a despesa de materiais (Custos Variáveis), avaliar impostos e reavaliar despesas fixas.
Seus conselhos devem ser práticos, profissionais, elegantes e direcionados especificamente a um proprietário de fábrica de móveis sob medida.
Retorne sua resposta estritamente no formato JSON especificado.`;

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: `${systemInstruction}\n\nDados financeiros para análise:\n${financePrompt}` }],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: {
                type: "OBJECT",
                properties: {
                  health_status: { type: "STRING", enum: ["Excellent", "Good", "Regular", "Bad"] },
                  analysis_summary: { type: "STRING" },
                  variable_cost_feedback: { type: "STRING" },
                  fixed_expense_feedback: { type: "STRING" },
                  recommendations: {
                    type: "ARRAY",
                    items: { type: "STRING" },
                  },
                },
                required: ["health_status", "analysis_summary", "variable_cost_feedback", "fixed_expense_feedback", "recommendations"],
              },
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return new Response(
          JSON.stringify({ error: errorData?.error?.message || `Erro Gemini HTTP ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const result = await response.json();
      const textContent = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      const parsedResult = JSON.parse(textContent || "{}");

      return new Response(
        JSON.stringify({ data: parsedResult }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "partner-chat") {
      const { systemPrompt, messages } = payload;

      const contents = (messages || []).map((m: any) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }],
            },
            contents,
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: 2048,
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return new Response(
          JSON.stringify({ error: errorData?.error?.message || `Erro Gemini HTTP ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const result = await response.json();
      const reply = result?.candidates?.[0]?.content?.parts?.[0]?.text || "Sem resposta no momento.";

      return new Response(
        JSON.stringify({ data: { reply } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "parse-danfe") {
      const { base64DataUrl, rawText } = payload || {};
      const parts: any[] = [
        {
          text: `Você é um leitor especialista de Notas Fiscais Eletrônicas (NF-e / DANFE) brasileiras para uma marcenaria (BJL Planejados).
Extraia todos os dados da nota fiscal (da imagem, PDF ou texto fornecido) e retorne EXATAMENTE um objeto JSON com:
- accessKey: Chave de acesso de 44 dígitos numéricos (apenas números, se encontrada)
- invoiceNumber: Número da nota fiscal (ex: "14520")
- series: Série da nota (ex: "1")
- issueDate: Data de emissão no formato YYYY-MM-DD
- emitterName: Razão social ou nome fantasia do fornecedor/emitente
- emitterCnpj: CNPJ do fornecedor/emitente
- totalAmount: Valor total da nota (número decimal)
- items: Lista de produtos/materiais da nota, cada um com: code (código), name (descrição do produto), ncm, cfop, unit (UN, CH, MT, etc.), quantity (número), unitPrice (número), totalPrice (número).`,
        },
      ];

      if (rawText) {
        parts.push({ text: `Texto extraído da DANFE / Portal SEFAZ:\n${rawText}` });
      }

      if (base64DataUrl) {
        const match = base64DataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,(.+)$/);
        if (match) {
          parts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2],
            },
          });
        }
      }

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return new Response(
          JSON.stringify({ error: errorData?.error?.message || `Erro Gemini HTTP ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const result = await response.json();
      const textContent = result?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
      const parsedResult = JSON.parse(textContent);

      return new Response(
        JSON.stringify({ data: parsedResult }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "analyze-wall-measurement") {
      const { base64DataUrl, roomType, wallName, measurementMode, architectNotes } = payload || {};
      const match = base64DataUrl?.match(/^data:(image\/[a-zA-Z0-9.+/-]+);base64,(.+)$/);
      if (!match) {
        return new Response(
          JSON.stringify({ error: "Formato de imagem inválido." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const mimeType = match[1];
      const base64Data = match[2];
      const modeLabel =
        measurementMode === "final"
          ? "MEDIDA FINAL EXECUTIVA (para fabricação/plano de corte — exige máxima precisão de bonecas, tomadas, pontos hidráulicos, cortineiro, vigas e desnível)"
          : "MEDIDA PARA ORÇAMENTO (levantamento comercial rápido na casa do cliente)";

      const prompt = `Você é um Engenheiro Mestre de Medição Técnica de Marcenaria de Alto Padrão da BJL Planejados.
Analise esta foto real tirada no tablet dentro da casa do cliente.
Contexto:
- Ambiente: "${roomType || "Quarto"}"
- Parede: "${wallName || "Parede 1"}"
- Tipo de Medição: ${modeLabel}
${architectNotes ? `- Observações / Projeto do Arquiteto: ${architectNotes}` : ""}

Identifique visualmente na foto onde estão a parede principal, piso, teto/gesso, portas (e boneca da porta), janelas (e peitoril), tomadas/interruptores, pontos de água/esgoto/gás, ar-condicionado, pedras/bancadas, nichos ou vigas/pilares, e posicione LINHAS DE COTA ("line") e PINOS DE PONTO ("pin") em coordenadas percentuais (0 a 100) exatamente sobre os elementos visíveis na imagem.
Deixe o campo "value" como string vazia "" para o marceneiro digitar o valor medido na trena.
Escolha "color" entre: "amber", "cyan", "emerald", "rose", "violet".

Retorne EXATAMENTE um JSON com:
- wallSummary: string
- detectedElements: string[]
- lines: Array<{ id, kind: "line"|"pin", label, value: "", unit: "cm", x1, y1, x2, y2, color, category, notes, required }>
- checklist: Array<{ id, label, hint, checked: false }>
- carpentryAlerts: string[]`;

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType, data: base64Data } },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2,
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return new Response(
          JSON.stringify({ error: errorData?.error?.message || `Erro Gemini HTTP ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const result = await response.json();
      const textContent = result?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
      const parsedResult = JSON.parse(textContent);

      return new Response(
        JSON.stringify({ data: parsedResult }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "parse-quick-transaction") {
      const {
        text,
        todayISO,
        categories,
        subcategories,
        paymentMethods,
        institutions,
        serviceOrders,
      } = payload || {};

      if (!text || typeof text !== "string") {
        return new Response(
          JSON.stringify({ error: "Texto do lançamento é obrigatório." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const prompt = `Você é o assistente financeiro de Lançamento Rápido da BJL Móveis Planejados (marcenaria sob medida).
Data de HOJE (Brasil): ${todayISO || new Date().toISOString().split("T")[0]}.

Interprete a frase do usuário (mesmo com erros de digitação ou linguagem informal) e extraia um lançamento financeiro estruturado em JSON.

LISTAS OFICIAIS DO SISTEMA (USE EXATAMENTE ESTES NOMES):
- Formas de Pagamento (paymentMethod): ${JSON.stringify(paymentMethods || [])}
- Instituições Financeiras (financialInstitution): ${JSON.stringify(institutions || [])}
- Categorias Oficiais (category): ${JSON.stringify(categories || {})}
- Subcategorias por Categoria (subcategory): ${JSON.stringify(subcategories || {})}
${Array.isArray(serviceOrders) && serviceOrders.length > 0 ? `- Ordens de Serviço recentes: ${JSON.stringify(serviceOrders)}` : ""}

REGRAS OBRIGATÓRIAS:
1. Cartão Itaú -> paymentMethod: "Cartão Itaú", financialInstitution: "Banco Itaú" (salvo indicação contrária), status: "pending", paymentDate: null (sem data de efetivação), vencimento na próxima fatura dia 20.
2. Cartão Nubank -> paymentMethod: "Cartão Nubank", financialInstitution: "Nubank" (salvo indicação contrária), status: "pending", paymentDate: null (sem data de efetivação), vencimento na próxima fatura dia 14.
3. Cartão Mercado Pago -> paymentMethod: "Cartão Mercado Pago", financialInstitution: "Mercado Pago" (salvo indicação contrária), status: "pending", paymentDate: null (sem data de efetivação), vencimento na próxima fatura dia 4.
4. Pago no Pix / Pix -> paymentMethod: "Pix", status: "paid", paymentDate igual à competenceDate (data do lançamento), dueDate igual à competenceDate.
5. Dinheiro -> paymentMethod: "Dinheiro", financialInstitution: "Dinheiro", status: "paid", paymentDate igual à competenceDate.
6. description: limpa e profissional (ex: "Puxador - Rossi").
7. contact: nome do fornecedor/loja ou cliente (ex: "Rossi").
8. installments: número inteiro de parcelas (1 se à vista).

Frase do usuário:
"""${text}"""`;

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.1,
              responseSchema: {
                type: "OBJECT",
                properties: {
                  type: { type: "STRING", enum: ["expense", "income"] },
                  description: { type: "STRING" },
                  amount: { type: "NUMBER" },
                  category: { type: "STRING" },
                  subcategory: { type: "STRING" },
                  contact: { type: "STRING" },
                  financialInstitution: { type: "STRING" },
                  paymentMethod: { type: "STRING" },
                  competenceDate: { type: "STRING" },
                  dueDate: { type: "STRING" },
                  paymentDate: { type: "STRING", nullable: true },
                  status: { type: "STRING", enum: ["paid", "pending"] },
                  installments: { type: "INTEGER" },
                  orderService: { type: "STRING" },
                },
                required: [
                  "type",
                  "description",
                  "amount",
                  "category",
                  "subcategory",
                  "contact",
                  "financialInstitution",
                  "paymentMethod",
                  "competenceDate",
                  "dueDate",
                  "status",
                ],
              },
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return new Response(
          JSON.stringify({ error: errorData?.error?.message || `Erro Gemini HTTP ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const result = await response.json();
      const textContent = result?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
      const parsedResult = JSON.parse(textContent);

      return new Response(
        JSON.stringify({ data: parsedResult }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: `Ação inválida: ${action}` }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ error: error?.message || "Erro interno no servidor da Edge Function." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
