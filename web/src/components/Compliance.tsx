import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { Addr, BlockedBox, Card, Chip } from "./ui";
import { publicClient } from "../chain";
import { C, type ChainState, type Offer } from "../store";
import { decodeCode, MESSAGES, primaryFailure, RULES, type RuleCode } from "../rules";
import { brl } from "../format";

export function Compliance({ state, offer, me, onGoSettle, proveOnChain }: {
  state: ChainState; offer?: Offer; me?: Address; onGoSettle: () => void; proveOnChain: (o: Offer) => void;
}) {
  const [codes, setCodes] = useState<RuleCode[] | null>(null);

  useEffect(() => {
    if (!offer || !me) return setCodes(null);
    publicClient
      .readContract({ ...C.compliance, functionName: "evaluateAll", args: [offer.seller, me, offer.amount] })
      .then((r) => setCodes((r as readonly Hex[]).map(decodeCode)));
  }, [offer, me, state]);

  if (!offer) return <Card title="Compliance"><p className="text-smoke">Escolha uma oferta na aba Ofertas e clique em “Analisar”.</p></Card>;

  const first = codes ? primaryFailure(codes) : null;
  const buyerWallet = state.wallets.find((w) => w.address.toLowerCase() === me?.toLowerCase());
  const resulting = (buyerWallet?.balance ?? 0n) + offer.amount;
  const limit = (state.totalSupply * BigInt(state.maxConcentrationBps)) / 10000n;
  const isSeller = me?.toLowerCase() === offer.seller.toLowerCase();

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      <Card
        title={`Compliance da oferta #${offer.id}`}
        subtitle="ComplianceModule.evaluateAll(vendedor, você, cotas) — executado agora na blockchain, na ordem 0 → 4."
      >
        <div className="mb-4 grid gap-1 text-sm">
          <span>Vendedor: <Addr a={offer.seller} /></span>
          <span>Comprador (você): {me ? <Addr a={me} /> : "—"}</span>
          <span>Quantidade: <b>{String(offer.amount)} cotas</b> · {brl(offer.amount * offer.unitPriceCents)}</span>
        </div>
        <ol className="space-y-2">
          {RULES.map((r, i) => {
            const code = codes?.[i];
            const ok = code === "OK";
            const isFirst = code && code === first && MESSAGES[code].rule === r.order;
            return (
              <li key={r.order} className={`flex items-start gap-3 rounded-lg border p-3 ${!code ? "border-white/10" : ok ? "border-white/10" : isFirst ? "border-cherry bg-cherry/10" : "border-cherry/40"}`}>
                <span className="mono mt-0.5 w-6 text-smoke">{r.order}</span>
                <div className="flex-1">
                  <p className="font-medium">{r.name}</p>
                  <p className="text-xs text-smoke">{r.question}</p>
                  {r.order === 4 && <p className="mt-1 text-xs text-smoke">Saldo final: {String(resulting)} de no máximo {String(limit)} cotas</p>}
                  {code && !ok && <p className="mt-1 text-sm text-white">{MESSAGES[code].message} <span className="mono text-xs text-cherry">{code}</span></p>}
                </div>
                {code ? <Chip tone={ok ? "ok" : "bad"}>{ok ? "Aprovada" : isFirst ? "Bloqueia" : "Falha"}</Chip> : <Chip>…</Chip>}
              </li>
            );
          })}
        </ol>
      </Card>

      <div className="space-y-5">
        <Card title="Decisão">
          {isSeller ? (
            <p className="text-smoke">Você é o vendedor desta oferta. Troque para uma carteira compradora no topo da página.</p>
          ) : !codes ? (
            <p className="text-smoke">Avaliando…</p>
          ) : first ? (
            <div className="space-y-4">
              <BlockedBox
                title={MESSAGES[first].message}
                lines={[
                  first === "ERR_BUYER_REVOKED" ? "Revalidação executada no aceite. Saldos mantidos íntegros." : "Nenhuma cota foi movimentada. Saldos mantidos íntegros.",
                  MESSAGES[first].guidance,
                ]}
              />
              <p className="text-xs text-smoke">Código técnico: <span className="mono">{first}</span> (regra {MESSAGES[first].rule})</p>
              <div className="rounded-lg border border-white/10 p-3 text-sm">
                <p className="mb-2 text-smoke">Quer provar que o bloqueio é do contrato, não da tela?</p>
                <button className="btn-ghost" onClick={() => proveOnChain(offer)}>Enviar a liquidação mesmo assim</button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-pass">As 5 verificações passaram neste instante.</p>
              <p className="text-sm text-smoke">O contrato vai verificar tudo DE NOVO no momento exato da liquidação.</p>
              <button className="btn w-full" onClick={onGoSettle}>Ir para liquidação</button>
            </div>
          )}
        </Card>
        <Card title="Dica para a demonstração" subtitle="Cenário do desafio">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-smoke">
            <li>Como <b className="text-white">Carteira B</b>, analise a oferta de 20 cotas: tudo aprovado.</li>
            <li>Troque para <b className="text-white">Governança</b> e clique “Revogar” na Carteira B.</li>
            <li>Volte para B: a regra 2 bloqueia com a frase oficial.</li>
            <li>Reaprove B e liquide: funciona, uma única vez.</li>
          </ol>
        </Card>
      </div>
    </div>
  );
}
