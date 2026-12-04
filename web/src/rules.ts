// Tradução dos códigos do contrato para linguagem de gente.
// Esta tabela é a "matriz de decisões" exigida pelo desafio: entrada → regra → código → mensagem.

import { BaseError, ContractFunctionRevertedError, hexToString, type Hex } from "viem";

export type RuleCode =
  | "OK"
  | "ERR_ATTESTATION_EXPIRED"
  | "ERR_SENDER_NOT_ELIGIBLE"
  | "ERR_SENDER_JURISDICTION"
  | "ERR_BUYER_REVOKED"
  | "ERR_BUYER_NOT_APPROVED"
  | "ERR_BUYER_JURISDICTION"
  | "ERR_LOCKUP_ACTIVE"
  | "ERR_CONCENTRATION_LIMIT";

export const RULES = [
  { order: 0, name: "Lastro", question: "A atestação de lastro está válida e cobre todas as cotas?" },
  { order: 1, name: "Vendedor", question: "A carteira vendedora está aprovada e numa jurisdição permitida?" },
  { order: 2, name: "Comprador", question: "A carteira compradora está aprovada e numa jurisdição permitida?" },
  { order: 3, name: "Carência", question: "O prazo de carência do vendedor já terminou?" },
  { order: 4, name: "Concentração", question: "Depois da compra, o comprador terá no máximo 20% de todas as cotas?" },
] as const;

export const MESSAGES: Record<RuleCode, { rule: number; message: string; guidance: string }> = {
  OK: { rule: -1, message: "Aprovada", guidance: "" },
  ERR_ATTESTATION_EXPIRED: {
    rule: 0,
    message: "A atestação de lastro venceu ou não cobre as cotas em circulação",
    guidance: "Nenhuma cota se move até o emissor publicar uma nova atestação válida.",
  },
  ERR_SENDER_NOT_ELIGIBLE: {
    rule: 1,
    message: "A carteira vendedora precisa de nova aprovação",
    guidance: "O vendedor deve pedir revisão do cadastro à governança. Nenhum documento é exibido aqui.",
  },
  ERR_SENDER_JURISDICTION: {
    rule: 1,
    message: "A jurisdição da carteira vendedora não é permitida",
    guidance: "Cotas registradas em jurisdição restrita não podem ser vendidas.",
  },
  ERR_BUYER_REVOKED: {
    rule: 2,
    message: "A carteira compradora precisa de nova aprovação",
    guidance:
      "A aprovação desta carteira foi revogada depois que a oferta foi vista. Solicite a revisão do cadastro à governança; nenhum documento pessoal é exibido aqui.",
  },
  ERR_BUYER_NOT_APPROVED: {
    rule: 2,
    message: "A carteira compradora ainda não foi aprovada",
    guidance: "Conclua o cadastro com a governança antes de comprar.",
  },
  ERR_BUYER_JURISDICTION: {
    rule: 2,
    message: "A jurisdição da carteira compradora não é permitida",
    guidance: "Use uma carteira registrada em jurisdição permitida (J1 ou J2).",
  },
  ERR_LOCKUP_ACTIVE: {
    rule: 3,
    message: "As cotas do vendedor ainda estão em período de carência",
    guidance: "A venda fica liberada automaticamente no instante em que a carência termina.",
  },
  ERR_CONCENTRATION_LIMIT: {
    rule: 4,
    message: "A compra deixaria o comprador com mais de 20% das cotas",
    guidance: "Reduza a quantidade ou escolha outra oferta menor.",
  },
};

/** bytes32 de texto (ex.: 0x4552525f...) → "ERR_..." */
export function decodeCode(hex: Hex): RuleCode {
  return hexToString(hex, { size: 32 }).replace(/\0+$/, "") as RuleCode;
}

/** Ordem 0→4: o primeiro código que não é OK é o motivo principal. */
export function primaryFailure(codes: RuleCode[]): RuleCode | null {
  return codes.find((c) => c !== "OK") ?? null;
}

const CONTRACT_ERRORS: Record<string, string> = {
  OfferNotOpen: "Esta oferta não está mais aberta (já liquidada ou cancelada).",
  OfferExpired: "O prazo desta oferta terminou.",
  OfferNotFound: "Oferta não encontrada.",
  NotSeller: "Só a carteira que criou a oferta pode cancelá-la.",
  SelfTrade: "O vendedor não pode comprar a própria oferta.",
  InvalidOffer: "Dados da oferta inválidos (quantidade, preço, prazo até 30 dias, spread até 10%).",
  InsufficientBalance: "Saldo de cotas insuficiente para esta oferta.",
  InsufficientAllowance: "Falta autorizar o mercado a movimentar as cotas (passo 1).",
  AccessControlUnauthorizedAccount: "Esta carteira não tem permissão para esta ação de governança.",
  ValidUntilInPast: "A validade da atestação precisa estar no futuro.",
  WalletNotRegistered: "Carteira ainda não cadastrada.",
  ERC20InsufficientAllowance: "O vendedor retirou a autorização de venda destas cotas.",
  ERC20InsufficientBalance: "O vendedor não tem mais saldo suficiente para esta oferta.",
};

/** Transforma qualquer erro de transação em { código, frase amigável }. */
export function explainError(err: unknown): { code: string; message: string } {
  if (err instanceof BaseError) {
    const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data) {
      const name = reverted.data.errorName;
      if (name === "TransferNotCompliant") {
        const code = decodeCode(reverted.data.args?.[0] as Hex);
        return { code, message: MESSAGES[code]?.message ?? code };
      }
      return { code: name, message: CONTRACT_ERRORS[name] ?? name };
    }
    return { code: "TX_ERROR", message: err.shortMessage };
  }
  return { code: "ERROR", message: err instanceof Error ? err.message : String(err) };
}
