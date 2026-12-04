import { useEffect, useState } from "react";
import type { Address, Hash } from "viem";
import { Addr, BlockedBox, Card, Chip, Row, TxLink } from "./ui";
import { publicClient } from "../chain";
import { C, type ChainState, type Offer } from "../store";
import { brl, OFFER_STATUS, pct } from "../format";
import type { RunResult } from "../App";

type Quote = { grossCents: bigint; spreadCents: bigint; penaltyCents: bigint; buyerPaysCents: bigint; sellerReceivesCents: bigint };
type Receipt = { hash: Hash; block: bigint; sellerBefore: bigint; sellerAfter: bigint; buyerBefore: bigint; buyerAfter: bigint; supplyBefore: bigint; supplyAfter: bigint };

export function Settlement({ state, offer, me, settle }: { state: ChainState; offer?: Offer; me?: Address; settle: (o: Offer) => Promise<RunResult> }) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setReceipt(null);
    setBlocked(null);
    if (!offer) return;
    publicClient.readContract({ ...C.market, functionName: "quoteOffer", args: [offer.id] }).then((q) => setQuote(q as Quote));
  }, [offer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!offer) return <Card title="Liquidação"><p className="text-smoke">Escolha uma oferta e passe pela aba Compliance.</p></Card>;
  const live = state.offers.find((o) => o.id === offer.id) ?? offer;
  const bal = (a?: string) => state.wallets.find((w) => w.address.toLowerCase() === a?.toLowerCase())?.balance ?? 0n;

  async function execute() {
    setBusy(true);
    setBlocked(null);
    const before = { s: bal(offer!.seller), b: bal(me), sup: state.totalSupply };
    const res = await settle(offer!);
    if (res.ok && res.hash) {
      const [sa, ba, sup] = await Promise.all([
        publicClient.readContract({ ...C.token, functionName: "balanceOf", args: [offer!.seller] }),
        publicClient.readContract({ ...C.token, functionName: "balanceOf", args: [me!] }),
        publicClient.readContract({ ...C.token, functionName: "totalSupply" }),
      ]);
      setReceipt({ hash: res.hash, block: res.block!, sellerBefore: before.s, sellerAfter: sa as bigint, buyerBefore: before.b, buyerAfter: ba as bigint, supplyBefore: before.sup, supplyAfter: sup as bigint });
    } else if (res.error) setBlocked(res.error);
    setBusy(false);
  }

  const conserved = receipt && receipt.sellerBefore - receipt.sellerAfter === receipt.buyerAfter - receipt.buyerBefore && receipt.supplyBefore === receipt.supplyAfter;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      <Card title={`Liquidação da oferta #${offer.id}`} subtitle="Memória de cálculo devolvida por SecondaryMarket.quoteOffer(offerId)">
        <div className="mb-3 text-sm">Vendedor <Addr a={offer.seller} /> → Comprador {me ? <Addr a={me} /> : "—"}</div>
        {quote && (
          <div>
            <Row k={`Preço das cotas (${offer.amount} × ${brl(offer.unitPriceCents)})`} v={brl(quote.grossCents)} />
            <Row k={`Spread ${pct(offer.spreadBps)} · pago pelo ${offer.buyerPaysSpread ? "comprador" : "vendedor"}`} v={brl(quote.spreadCents)} />
            <Row k="Penalidade (cancelamento antes do aceite é gratuito)" v={brl(quote.penaltyCents)} />
            <Row k="Total pago pelo comprador" v={brl(quote.buyerPaysCents)} strong />
            <Row k="Valor recebido pelo vendedor" v={brl(quote.sellerReceivesCents)} />
          </div>
        )}
        <p className="mt-4 text-xs text-smoke">
          Valores fictícios em reais, só para a memória de cálculo. On-chain, apenas as cotas mudam de carteira; o pagamento fica fora do escopo da demonstração.
        </p>
        <button className="btn mt-5 w-full py-3" disabled={busy || !me || live.status !== 0} onClick={execute}>
          {busy ? "Executando… o contrato revalida tudo neste bloco" : live.status === 0 ? "Executar liquidação" : `Oferta ${OFFER_STATUS[live.status].toLowerCase()}`}
        </button>
      </Card>

      <Card title="Comprovante">
        {receipt ? (
          <div className="space-y-1">
            <Chip tone="ok">Liquidada (única)</Chip>
            <Row k="Transação" v={<TxLink hash={receipt.hash} />} />
            <Row k="Bloco" v={String(receipt.block)} />
            <Row k="Vendedor" v={`${receipt.sellerBefore} → ${receipt.sellerAfter} cotas`} />
            <Row k="Comprador" v={`${receipt.buyerBefore} → ${receipt.buyerAfter} cotas`} />
            <Row k="Supply total" v={`${receipt.supplyBefore} → ${receipt.supplyAfter} cotas`} />
            <p className={`pt-2 text-sm ${conserved ? "text-pass" : "text-cherry"}`}>
              {conserved ? "Conservação de saldo confirmada: nenhuma cota criada ou perdida." : "Atenção: saldos não conferem."}
            </p>
            <p className="pt-2 text-xs text-smoke">Tente clicar de novo: o contrato marcou a oferta como LIQUIDADA antes de mover as cotas, então uma segunda execução sempre falha.</p>
          </div>
        ) : blocked ? (
          <BlockedBox title={blocked} lines={["A transação foi revertida pelo contrato. Saldos mantidos íntegros."]} />
        ) : live.status === 1 ? (
          <p className="text-smoke">Esta oferta já foi liquidada para <Addr a={live.buyer} />.</p>
        ) : (
          <p className="text-smoke">Ainda não executada.</p>
        )}
      </Card>
    </div>
  );
}
