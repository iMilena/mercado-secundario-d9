import { useState } from "react";
import type { Address } from "viem";
import { isAddress, keccak256, toHex } from "viem";
import { Addr, Card, Chip, Field } from "./ui";
import { isLocal, testClient } from "../chain";
import { C, type ChainState } from "../store";
import { JURISDICTIONS, pct, relative, STATUS } from "../format";
import type { Run } from "../App";

const statusTone = (s: number) => (s === 2 ? "ok" : s === 3 ? "bad" : "warn") as "ok" | "bad" | "warn";

export function Governance({ state, run, refresh }: { state: ChainState; run: Run; refresh: () => void }) {
  const limit = (state.totalSupply * BigInt(state.maxConcentrationBps)) / 10000n;
  return (
    <div className="space-y-5">
      <p className="text-sm text-smoke">
        Cadastros reais na blockchain. Só carteiras com os papéis REGISTRAR, ISSUER e ATTESTER conseguem executar estas ações (na rede local, use “Governança” no seletor do topo).
      </p>

      <Card title="Carteiras cadastradas" subtitle={`IdentityRegistry · limite de concentração ${pct(state.maxConcentrationBps)} = ${limit} cotas por carteira`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="label text-left">
              <tr><th className="py-2">Carteira</th><th>Status</th><th>Jurisdição</th><th>Carência</th><th className="text-right">Saldo</th><th /></tr>
            </thead>
            <tbody>
              {state.wallets.map((w) => {
                const locked = w.unlockTimestamp > state.now;
                const jOk = state.allowedJurisdictions[w.jurisdiction];
                return (
                  <tr key={w.address} className="border-t border-white/5">
                    <td className="py-3"><Addr a={w.address} /></td>
                    <td><Chip tone={statusTone(w.status)}>{STATUS[w.status]}</Chip></td>
                    <td><Chip tone={jOk ? "neutral" : "bad"}>{JURISDICTIONS[w.jurisdiction] ?? `J${w.jurisdiction}`} · {jOk ? "permitida" : "restrita"}</Chip></td>
                    <td className="text-xs">{locked ? <span className="text-amber-300">libera {relative(w.unlockTimestamp, state.now)}</span> : <span className="text-smoke">livre</span>}</td>
                    <td className="text-right">{String(w.balance)} <span className="text-xs text-smoke">({state.totalSupply ? ((Number(w.balance) * 100) / Number(state.totalSupply)).toFixed(1) : 0}%)</span></td>
                    <td className="text-right">
                      {w.status === 2 ? (
                        <button className="btn-danger" onClick={() => run("Revogar carteira", C.identity, "revokeWallet", [w.address])}>Revogar</button>
                      ) : (
                        <button className="btn-ghost" onClick={() => run("Aprovar carteira", C.identity, "approveWallet", [w.address])}>Aprovar</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <WalletForm run={run} now={state.now} />
        <MintForm run={run} />
        <AttestationForm run={run} supply={state.totalSupply} now={state.now} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Jurisdições fictícias" subtitle="J1 e J2 permitidas; J9 restrita por padrão">
          <div className="flex flex-wrap gap-3">
            {[1, 2, 9].map((j) => (
              <button key={j} className={state.allowedJurisdictions[j] ? "btn-ghost" : "btn-danger"} onClick={() => run(`Alterar J${j}`, C.identity, "setAllowedJurisdiction", [j, !state.allowedJurisdictions[j]])}>
                J{j}: {state.allowedJurisdictions[j] ? "permitida" : "restrita"} · alternar
              </button>
            ))}
          </div>
        </Card>
        {isLocal && (
          <Card title="Relógio da blockchain (só na rede local)" subtitle="Para demonstrar carência e expiração sem esperar dias">
            <div className="flex flex-wrap gap-3">
              {[["+1 hora", 3600], ["+1 dia", 86400], ["+3 dias", 3 * 86400]].map(([label, secs]) => (
                <button key={label} className="btn-ghost" onClick={async () => { await testClient.increaseTime({ seconds: Number(secs) }); await testClient.mine({ blocks: 1 }); refresh(); }}>
                  Avançar {label}
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function WalletForm({ run, now }: { run: Run; now: bigint }) {
  const [addr, setAddr] = useState("");
  const [status, setStatus] = useState("2");
  const [jur, setJur] = useState("1");
  const [lockMin, setLockMin] = useState("0");
  const valid = isAddress(addr);
  return (
    <Card title="Cadastrar / alterar carteira" subtitle="setWallet(endereço, status, jurisdição, fim da carência)">
      <div className="space-y-3">
        <Field label="Endereço EVM"><input className="input mono" placeholder="0x…" value={addr} onChange={(e) => setAddr(e.target.value.trim())} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="1">Pendente</option><option value="2">Aprovada</option><option value="3">Revogada</option>
            </select>
          </Field>
          <Field label="Jurisdição">
            <select className="input" value={jur} onChange={(e) => setJur(e.target.value)}>
              <option value="1">J1</option><option value="2">J2</option><option value="9">J9</option>
            </select>
          </Field>
        </div>
        <Field label="Carência (minutos a partir de agora)" hint="0 = sem carência"><input className="input" value={lockMin} onChange={(e) => setLockMin(e.target.value)} inputMode="numeric" /></Field>
        <button
          className="btn w-full"
          disabled={!valid}
          onClick={() => {
            const unlock = Number(lockMin) > 0 ? now + BigInt(Number(lockMin) * 60) : 0n;
            run("Cadastrar carteira", C.identity, "setWallet", [addr as Address, Number(status), Number(jur), unlock]);
          }}
        >
          Gravar na blockchain
        </button>
      </div>
    </Card>
  );
}

function MintForm({ run }: { run: Run }) {
  const [addr, setAddr] = useState("");
  const [qty, setQty] = useState("100");
  return (
    <Card title="Emitir cotas" subtitle="mint — exige lastro suficiente e destinatário aprovado">
      <div className="space-y-3">
        <Field label="Destinatário"><input className="input mono" placeholder="0x…" value={addr} onChange={(e) => setAddr(e.target.value.trim())} /></Field>
        <Field label="Quantidade"><input className="input" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" /></Field>
        <button className="btn w-full" disabled={!isAddress(addr) || !(Number(qty) > 0)} onClick={() => run("Emitir cotas", C.token, "mint", [addr as Address, BigInt(qty)])}>
          Emitir
        </button>
      </div>
    </Card>
  );
}

function AttestationForm({ run, supply, now }: { run: Run; supply: bigint; now: bigint }) {
  const [issuer, setIssuer] = useState("Custodiante Fictício D9");
  const [volume, setVolume] = useState(String(supply > 0n ? supply : 1000n));
  const [days, setDays] = useState("30");
  return (
    <Card title="Atestação de lastro" subtitle="publishAttestation / expireNow">
      <div className="space-y-3">
        <Field label="Emissor"><input className="input" value={issuer} onChange={(e) => setIssuer(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Volume (cotas)"><input className="input" value={volume} onChange={(e) => setVolume(e.target.value)} /></Field>
          <Field label="Validade (dias)"><input className="input" value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        </div>
        <button
          className="btn w-full"
          onClick={() =>
            run("Publicar atestação", C.attestation, "publishAttestation", [
              issuer,
              BigInt(volume || 0),
              now + BigInt(Number(days) * 86400),
              keccak256(toHex(`${issuer}|${volume}|${days}|${Date.now()}`)),
            ])
          }
        >
          Publicar nova atestação
        </button>
        <button className="btn-danger w-full" onClick={() => run("Simular vencimento", C.attestation, "expireNow")}>Simular vencimento agora</button>
      </div>
    </Card>
  );
}
