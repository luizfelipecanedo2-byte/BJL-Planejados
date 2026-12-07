import { describe, expect, it } from "vitest";
import {
  applyQuickLaunchBusinessRules,
  calculateNextCardDueDate,
  detectQuickLaunchChecklist,
  parseQuickTransactionLocal,
  recalculateForPaymentMethodChange,
  shiftISODateMonths,
} from "@/lib/quickLaunchRules";

describe("Regras de Lançamento Rápido com IA", () => {
  it("calcula próxima fatura corretamente antes e depois do dia de vencimento", () => {
    // Antes do dia 20 -> mesmo mês dia 20
    expect(calculateNextCardDueDate("2026-12-03", 20)).toBe("2026-12-20");
    // No próprio dia 20 -> mês seguinte dia 20 (virada de ano)
    expect(calculateNextCardDueDate("2026-12-20", 20)).toBe("2027-01-20");
    // Depois do dia 20 -> mês seguinte dia 20
    expect(calculateNextCardDueDate("2026-12-25", 20)).toBe("2027-01-20");

    // Nubank dia 14
    expect(calculateNextCardDueDate("2026-12-03", 14)).toBe("2026-12-14");
    expect(calculateNextCardDueDate("2026-12-14", 14)).toBe("2027-01-14");
    expect(calculateNextCardDueDate("2026-12-18", 14)).toBe("2027-01-14");

    // Mercado Pago dia 4
    expect(calculateNextCardDueDate("2026-12-02", 4)).toBe("2026-12-04");
    expect(calculateNextCardDueDate("2026-12-04", 4)).toBe("2027-01-04");
    expect(calculateNextCardDueDate("2026-12-07", 4)).toBe("2027-01-04");
  });

  it("interpreta a frase exata do usuário (Cartão Itaú dia 20, não pago, sem efetivação)", () => {
    const frase =
      "Comprei um puxador no Rossi , foi 20 reais , coprei no cartão de credito do Itau , Instituição Itau , foi na data de hoje ";

    const res = parseQuickTransactionLocal(frase, "2026-12-03");

    expect(res.type).toBe("expense");
    expect(res.amount).toBe(20);
    expect(res.contact).toBe("Rossi");
    expect(res.description.toLowerCase()).toContain("puxador");
    expect(res.category).toBe("Custo com Materiais e Obras");
    expect(res.subcategory).toBe("Puxadores e Acessórios");
    expect(res.paymentMethod).toBe("Cartão Itaú");
    expect(res.financialInstitution).toBe("Banco Itaú");
    expect(res.competenceDate).toBe("2026-12-03");
    expect(res.dueDate).toBe("2026-12-20");
    expect(res.paymentDate).toBeNull();
    expect(res.status).toBe("pending");
  });

  it("interpreta compra no Cartão Nubank (próxima fatura dia 14, sem data de efetivação, não pago)", () => {
    const frase =
      "Comprei parafusos na Casa do Marceneiro, deu 85,50, no cartão Nubank, Instituição Nubank, hoje";

    const res = parseQuickTransactionLocal(frase, "2026-12-16");

    expect(res.amount).toBe(85.5);
    expect(res.paymentMethod).toBe("Cartão Nubank");
    expect(res.financialInstitution).toBe("Nubank");
    expect(res.competenceDate).toBe("2026-12-16");
    expect(res.dueDate).toBe("2027-01-14");
    expect(res.paymentDate).toBeNull();
    expect(res.status).toBe("pending");
  });

  it("interpreta compra de material no Cartão Mercado Pago (próxima fatura dia 4, sem data de efetivação, não pago)", () => {
    const frase =
      "Comprei chapas de MDF e ferragens na Leo Madeiras, foi 450 reais, no cartão Mercado Pago, Instituição Mercado Pago, hoje";

    const resAfterDay4 = parseQuickTransactionLocal(frase, "2026-12-07");
    expect(resAfterDay4.type).toBe("expense");
    expect(resAfterDay4.amount).toBe(450);
    expect(resAfterDay4.contact).toBe("Leo Madeiras");
    expect(resAfterDay4.category).toBe("Custo com Materiais e Obras");
    expect(resAfterDay4.paymentMethod).toBe("Cartão Mercado Pago");
    expect(resAfterDay4.financialInstitution).toBe("Mercado Pago");
    expect(resAfterDay4.competenceDate).toBe("2026-12-07");
    expect(resAfterDay4.dueDate).toBe("2027-01-04");
    expect(resAfterDay4.paymentDate).toBeNull();
    expect(resAfterDay4.status).toBe("pending");

    const resBeforeDay4 = parseQuickTransactionLocal(frase, "2026-12-02");
    expect(resBeforeDay4.dueDate).toBe("2026-12-04");
    expect(resBeforeDay4.paymentDate).toBeNull();
    expect(resBeforeDay4.status).toBe("pending");
  });

  it("não confunde Mercado Pago ou Mercado Livre com supermercado (Alimentação) nem captura 'Pago' como fornecedor", () => {
    const frase =
      "Comprei dobradiças no Mercado Livre, deu 120 reais, no cartão Mercado Pago, hoje";
    const res = parseQuickTransactionLocal(frase, "2026-12-07");

    expect(res.contact).toBe("Mercado Livre");
    expect(res.category).toBe("Custo com Materiais e Obras");
    expect(res.paymentMethod).toBe("Cartão Mercado Pago");
    expect(res.financialInstitution).toBe("Mercado Pago");
    expect(res.dueDate).toBe("2027-01-04");
    expect(res.status).toBe("pending");
  });

  it("interpreta compra paga no Pix com data de efetivação igual à data do lançamento", () => {
    const frase =
      "Comprei cola e fita de borda no Rossi, foi 64 reais, pago no pix, Instituição Itaú, hoje";

    const res = parseQuickTransactionLocal(frase, "2026-12-03");

    expect(res.amount).toBe(64);
    expect(res.paymentMethod).toBe("Pix");
    expect(res.financialInstitution).toBe("Banco Itaú");
    expect(res.competenceDate).toBe("2026-12-03");
    expect(res.dueDate).toBe("2026-12-03");
    expect(res.paymentDate).toBe("2026-12-03");
    expect(res.status).toBe("paid");
  });

  it("garante regras de negócio mesmo se a IA retornar status errado para Cartão Itaú", () => {
    const res = applyQuickLaunchBusinessRules(
      {
        type: "expense",
        description: "Puxador - Rossi",
        amount: 20,
        contact: "Rossi",
        paymentMethod: "Cartão Itaú",
        financialInstitution: "Itaú",
        competenceDate: "2026-12-03",
        dueDate: "2026-12-03", // IA errou e colocou hoje
        paymentDate: "2026-12-03", // IA errou e colocou efetivado
        status: "paid", // IA errou e colocou pago
      },
      "comprei no cartão itaú hoje",
      "2026-12-03"
    );

    expect(res.dueDate).toBe("2026-12-20");
    expect(res.paymentDate).toBeNull();
    expect(res.status).toBe("pending");
    expect(res.financialInstitution).toBe("Banco Itaú");
  });

  it("recalcula automaticamente ao trocar Forma de Pagamento no formulário de revisão", () => {
    const initial = parseQuickTransactionLocal(
      "Comprei puxador no Rossi, 20 reais, pago no pix Itaú hoje",
      "2026-12-03"
    );
    expect(initial.status).toBe("paid");
    expect(initial.paymentDate).toBe("2026-12-03");

    const toNubank = recalculateForPaymentMethodChange(initial, "Cartão Nubank");
    expect(toNubank.dueDate).toBe("2026-12-14");
    expect(toNubank.paymentDate).toBeNull();
    expect(toNubank.status).toBe("pending");
    expect(toNubank.financialInstitution).toBe("Nubank");

    const toMercadoPago = recalculateForPaymentMethodChange(initial, "Cartão Mercado Pago");
    expect(toMercadoPago.dueDate).toBe("2026-12-04");
    expect(toMercadoPago.paymentDate).toBeNull();
    expect(toMercadoPago.status).toBe("pending");
    expect(toMercadoPago.financialInstitution).toBe("Mercado Pago");

    const backToPix = recalculateForPaymentMethodChange(toMercadoPago, "Pix");
    expect(backToPix.dueDate).toBe("2026-12-03");
    expect(backToPix.paymentDate).toBe("2026-12-03");
    expect(backToPix.status).toBe("paid");
  });

  it("permite avançar/voltar mês da fatura preservando o dia 20 ou 14", () => {
    expect(shiftISODateMonths("2026-12-20", 1, 20)).toBe("2027-01-20");
    expect(shiftISODateMonths("2027-01-14", -1, 14)).toBe("2026-12-14");
  });

  it("detecta todos os 6 itens obrigatórios da Colinha em tempo real", () => {
    const chk = detectQuickLaunchChecklist(
      "Comprei um puxador no Rossi , foi 20 reais , coprei no cartão de credito do Itau , Instituição Itau , foi na data de hoje "
    );
    expect(chk.hasItem).toBe(true);
    expect(chk.hasVendor).toBe(true);
    expect(chk.hasAmount).toBe(true);
    expect(chk.hasPaymentMethod).toBe(true);
    expect(chk.hasInstitution).toBe(true);
    expect(chk.hasDate).toBe(true);
  });
});
