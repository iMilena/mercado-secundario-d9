import { describe, expect, it } from "vitest";
import { stringToHex } from "viem";
import { RULES, MESSAGES, decodeCode, primaryFailure, type RuleCode } from "./rules";
import { brl, pct, relative } from "./format";

describe("matriz de decisões", () => {
  it("decodifica o bytes32 devolvido pelo contrato", () => {
    expect(decodeCode(stringToHex("ERR_BUYER_REVOKED", { size: 32 }))).toBe("ERR_BUYER_REVOKED");
    expect(decodeCode(stringToHex("OK", { size: 32 }))).toBe("OK");
  });

  it("comprador revogado exibe exatamente a frase do desafio", () => {
    expect(MESSAGES.ERR_BUYER_REVOKED.message).toBe("A carteira compradora precisa de nova aprovação");
  });

  it("a primeira regra que falha (ordem 0→4) é o motivo principal", () => {
    const codes: RuleCode[] = ["OK", "OK", "ERR_BUYER_JURISDICTION", "ERR_LOCKUP_ACTIVE", "ERR_CONCENTRATION_LIMIT"];
    expect(primaryFailure(codes)).toBe("ERR_BUYER_JURISDICTION");
    expect(primaryFailure(["OK", "OK", "OK", "OK", "OK"])).toBeNull();
  });

  it("todo código de erro aponta para uma das 5 regras e tem orientação", () => {
    for (const [code, m] of Object.entries(MESSAGES)) {
      if (code === "OK") continue;
      expect(RULES.map((r) => r.order)).toContain(m.rule);
      expect(m.guidance.length).toBeGreaterThan(10);
    }
  });
});

describe("formatação da memória de cálculo", () => {
  it("centavos → reais", () => {
    expect(brl(1_515_000n).replace(/\s/g, " ")).toBe("R$ 15.150,00");
  });
  it("basis points → percentual", () => {
    expect(pct(2000)).toBe("20,00%");
    expect(pct(150)).toBe("1,50%");
  });
  it("tempo relativo ao relógio da blockchain", () => {
    expect(relative(3600 + 300, 0)).toBe("em 1h 05min");
    expect(relative(0, 120)).toBe("há 2min");
  });
});
