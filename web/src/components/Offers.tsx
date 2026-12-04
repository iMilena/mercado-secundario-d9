import { useState } from "react";
import type { Address } from "viem";
import { Addr, Card, Chip, Field, Row } from "./ui";
import { brl, dateTime, OFFER_STATUS, pct, relative } from "../format";
import { C, type ChainState, type Offer } from "../store";
import type { Run } from "../App";

const statusTone = (s: number) => (s === 0 ? "ok" : s === 1 ? "neutral" : "bad") as "ok" | "neutral" | "bad";

export function Offers({ state, me, run, onAnalyze }: { state: ChainState; me?: Address; run: Run; onAnalyze: (o: Offer) => void }) {
  const [showNew, setShowNew] = useState(false);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <Card
          title="Ofertas de cotas"
          subtitle="Lidas ao vivo do contrato SecondaryMarket. Nada aqui é fixo na tela."
          right={<button className="btn-ghost" onClick={() => setShowNew((v) => !v)}>{showNew ? "Fechar" : "+ Nova oferta"}</button>}
        >
          {showNew && <NewOffer me={me} state={state} run={run} onDone={() => setShowNew(false)} />}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="label text-left">
                <tr>
                  <th className="py-2">#</th><th>Vendedor</th><th className="text-right">Cotas</th><th className="text-right">Preço/cota</th>
                  <th className="text-right">Spread</th><th>Prazo</th><th>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {state.offers.length === 0 && (
                  <tr><td colSpan={8} className="py-6 text-center text-smoke">Nenhuma oferta ainda. Crie a primeira em “+ Nova oferta”.</td></tr>
                )}
                {state.offers.map((o) => (
                  <tr key={String(o.id)} className="border-t border-white/5">
                    <td className="py-3 mono">{String(o.id)}</td>
                    <td><Addr a={o.seller} /></td>
                    <td className="text-right font-semibold">{String(o.amount)}</td>
                    <td className="text-right">{brl(o.unitPriceCents)}</td>
                    <td className="text-right text-xs">{pct(o.spreadBps)}<br /><span className="text-smoke">{o.buyerPaysSpread ? "comprador paga" : "vendedor paga"}</span></td>
                    <td className="text-xs">{o.status === 0 || o.status === 3 ? relative(o.expiresAt, state.now) : dateTime(o.expiresAt)}</td>
                    <td><Chip tone={statusTone(o.status)}>{OFFER_STATUS[o.status]}</Chip></td>
                    <td className="space-x-2 whitespace-nowrap text-right">
                      {o.status === 0 ? (
                        <>
                          <button className="btn-ghost" onClick={() => onAnalyze(o)}>Analisar</button>
                          {me?.toLowerCase() === o.seller.toLowerCase() && (
                            <button className="btn-danger" onClick={() => run(`Cancelar oferta #${o.id}`, C.market, "cancelOffer", [o.id])}>Cancelar</button>
                          )}
                        </>
                      ) : (
                        <span className="text-xs text-smoke">{o.status === 1 ? "Encerrada · liquidada" : "Encerrada"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <AttestationCard state={state} />
    </div>
  );
}

export function AttestationCard({ state }: { state: ChainState }) {
  const a = state.attestation;
  const ok = state.attestationValid;
  return (
    <Card title="Atestação de lastro" subtitle="Lida do contrato AttestationRegistry">
      <div className={`mb-3 rounded-lg p-3 text-sm ${ok ? "border border-pass/30 text-pass" : "border-2 border-cherry bg-cherry/10 text-white"}`}>
        {ok ? "Válida · as cotas podem circular" : "Vencida ou insuficiente · todas as transferências estão travadas (Regra 0)"}
      </div>
      <Row k="Emissor" v={a.issuerLabel || "—"} />
      <Row k="Volume atestado" v={`${a.attestedVolume} cotas`} />
      <Row k="Cotas em circulação" v={`${state.totalSupply} cotas`} />
      <Row k="Emitida em" v={dateTime(a.issuedAt)} />
      <Row k="Válida até" v={<span className={ok ? "" : "text-cherry"}>{dateTime(a.validUntil)} · {relative(a.validUntil, state.now)}</span>} />
      <Row k="Hash do relatório" v={<span className="mono text-xs">{a.proofHash.slice(0, 14)}…</span>} />
      <p className="mt-3 text-xs text-smoke">
        Fonte de confiança: a carteira com papel ATTESTER. O contrato não audita o ativo real; ele só impede qualquer movimento quando a declaração vence ou não cobre o supply.
      </p>
    </Card>
  );
}

function NewOffer({ me, state, run, onDone }: { me?: Address; state: ChainState; run: Run; onDone: () => void }) {
  const [amount, setAmount] = useState("20");
  const [price, setPrice] = useState("750,00");
  const [hours, setHours] = useState("24");
  const [spread, setSpread] = useState("1");
  const [buyerPays, setBuyerPays] = useState(true);
  const [step, setStep] = useState<0 | 1 | 2>(0);

  const balance = state.wallets.find((w) => w.address.toLowerCase() === me?.toLowerCase())?.balance ?? 0n;
  const cents = BigInt(Math.round(Number(price.replace(/\./g, "").replace(",", ".")) * 100) || 0);
  const qty = BigInt(Number(amount) || 0);
  const spreadBps = Math.round(Number(spread.replace(",", ".")) * 100);
  const gross = qty * cents;

  async function submit() {
    setStep(1);
    const ok1 = await run("Passo 1/2 · autorizar o mercado a movimentar as cotas", C.token, "approve", [C.market.address, qty]);
    if (!ok1) return setStep(0);
    setStep(2);
    const ok2 = await run("Passo 2/2 · publicar a oferta", C.market, "createOffer", [qty, cents, BigInt(Number(hours) * 3600), spreadBps, buyerPays]);
    setStep(0);
    if (ok2) onDone();
  }

  return (
    <div className="mb-5 rounded-xl border border-white/10 bg-black/30 p-4">
      <p className="mb-3 text-sm text-smoke">
        Anunciando como <Addr a={me ?? "0x0000000000000000000000000000000000000000"} /> · saldo: <b className="text-white">{String(balance)} cotas</b>
      </p>
      <div className="grid gap-3 sm:grid-cols-5">
        <Field label="Cotas"><input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" /></Field>
        <Field label="Preço por cota (R$)"><input className="input" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Prazo">
          <select className="input" value={hours} onChange={(e) => setHours(e.target.value)}>
            <option value="1">1 hora</option><option value="12">12 horas</option><option value="24">24 horas</option><option value="72">3 dias</option>
          </select>
        </Field>
        <Field label="Spread (%)"><input className="input" value={spread} onChange={(e) => setSpread(e.target.value)} /></Field>
        <Field label="Quem paga o spread">
          <select className="input" value={buyerPays ? "b" : "s"} onChange={(e) => setBuyerPays(e.target.value === "b")}>
            <option value="b">Comprador</option><option value="s">Vendedor</option>
          </select>
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-smoke">Valor bruto: <b className="text-white">{brl(gross)}</b> · spread {pct(spreadBps)} = {brl((gross * BigInt(spreadBps)) / 10000n)}</p>
        <button className="btn" disabled={!me || step !== 0 || qty <= 0n || cents <= 0n} onClick={submit}>
          {step === 1 ? "Assinando passo 1/2…" : step === 2 ? "Assinando passo 2/2…" : "Anunciar oferta (2 transações)"}
        </button>
      </div>
    </div>
  );
}
