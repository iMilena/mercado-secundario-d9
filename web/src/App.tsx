import { useMemo, useState } from "react";
import type { Abi, Address, Hash, WalletClient } from "viem";
import { CHAIN_ID, chain, connectInjected, deployment, isLocal, localActors, localWallet } from "./chain";
import { C, sendRawTx, sendTx, useChainState, type Offer } from "./store";
import { explainError } from "./rules";
import { Offers } from "./components/Offers";
import { Compliance } from "./components/Compliance";
import { Settlement } from "./components/Settlement";
import { Governance } from "./components/Governance";
import { RulesPage } from "./components/RulesPage";
import { TxLink } from "./components/ui";

export type RunResult = { ok: boolean; hash?: Hash; block?: bigint; error?: string };
export type Run = (label: string, c: { address: Address; abi: Abi }, fn: string, args?: unknown[]) => Promise<boolean>;
type LogEntry = { id: number; label: string; status: "pending" | "ok" | "fail"; hash?: Hash; message?: string };

const TABS = [
  ["ofertas", "1 · Ofertas"],
  ["compliance", "2 · Compliance"],
  ["liquidacao", "3 · Liquidação"],
  ["governanca", "Governança"],
  ["regras", "Regras"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function App() {
  const { state, error, refresh } = useChainState();
  const [tab, setTab] = useState<Tab>("ofertas");
  const [offer, setOffer] = useState<Offer>();
  const [actorIdx, setActorIdx] = useState(2); // começa como Carteira B (compradora)
  const [injected, setInjected] = useState<WalletClient>();
  const [log, setLog] = useState<LogEntry[]>([]);

  const wallet: WalletClient | undefined = useMemo(
    () => (isLocal ? localWallet(localActors[actorIdx].account) : injected),
    [actorIdx, injected],
  );
  const me = wallet?.account?.address;

  const push = (e: LogEntry) => setLog((l) => [e, ...l.filter((x) => x.id !== e.id)].slice(0, 8));

  async function exec(label: string, fn: () => Promise<{ hash: Hash; receipt: { status: string; blockNumber: bigint } }>): Promise<RunResult> {
    if (!wallet) {
      push({ id: Date.now(), label, status: "fail", message: "Conecte uma carteira primeiro." });
      return { ok: false, error: "Conecte uma carteira primeiro." };
    }
    const id = Date.now();
    push({ id, label, status: "pending" });
    try {
      const { hash, receipt } = await fn();
      const ok = receipt.status === "success";
      push({ id, label, status: ok ? "ok" : "fail", hash, message: ok ? undefined : "Transação incluída na blockchain e REVERTIDA pelo contrato." });
      refresh();
      return { ok, hash, block: receipt.blockNumber, error: ok ? undefined : "Transação revertida pelo contrato" };
    } catch (e) {
      const { code, message } = explainError(e);
      push({ id, label, status: "fail", message: `${message} (${code})` });
      refresh();
      return { ok: false, error: message };
    }
  }

  const run: Run = async (label, c, fn, args = []) => (await exec(label, () => sendTx(wallet!, c, fn, args))).ok;
  const settle = (o: Offer) => exec(`Liquidar oferta #${o.id}`, () => sendTx(wallet!, C.market, "settleOffer", [o.id]));
  const proveOnChain = async (o: Offer) => {
    const r = await exec(`Envio forçado da liquidação #${o.id} (sem filtro da tela)`, () => sendRawTx(wallet!, C.market, "settleOffer", [o.id]));
    if (!r.ok) {
      // pede ao nó o motivo exato do revert
      await exec(`Motivo devolvido pelo contrato para #${o.id}`, () => sendTx(wallet!, C.market, "settleOffer", [o.id]));
    }
  };

  if (!deployment) {
    return (
      <Shell>
        <div className="glass p-6">
          <p className="text-lg font-semibold">Contratos não encontrados para a rede {CHAIN_ID}.</p>
          <p className="mt-2 text-smoke">Siga o passo “Rodar localmente” do README: suba o anvil e execute o script de deploy. Ele grava os endereços em <span className="mono">web/src/deployments/{CHAIN_ID}.json</span>.</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">Desafio 09 · {chain.name}{isLocal ? " (rede local de testes)" : " (testnet pública)"}</p>
          <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Transferência que só passa se puder</h1>
          <p className="mt-1 text-sm text-smoke">Mercado secundário de cotas fictícias com regras aplicadas dentro do smart contract.</p>
        </div>
        <div className="glass flex items-center gap-3 px-4 py-3">
          <span className="label">Atuando como</span>
          {isLocal ? (
            <select className="input w-72" value={actorIdx} onChange={(e) => setActorIdx(Number(e.target.value))}>
              {localActors.map((a, i) => <option key={a.key} value={i}>{a.label}</option>)}
            </select>
          ) : me ? (
            <span className="mono text-sm">{me.slice(0, 8)}…{me.slice(-6)}</span>
          ) : (
            <button className="btn" onClick={async () => { try { setInjected(await connectInjected()); } catch (e) { alert(explainError(e).message); } }}>Conectar MetaMask</button>
          )}
        </div>
      </header>

      <nav className="mb-6 flex flex-wrap gap-2">
        {TABS.map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} className={`rounded-full px-4 py-2 text-sm transition ${tab === key ? "bg-white text-black" : "border border-white/10 text-smoke hover:text-white"}`}>
            {label}
          </button>
        ))}
      </nav>

      {error && <div className="mb-4 rounded-lg border border-cherry/60 p-3 text-sm">Não foi possível ler a blockchain: {error}</div>}
      {!state ? (
        <p className="text-smoke">Lendo contratos…</p>
      ) : (
        <>
          {tab === "ofertas" && <Offers state={state} me={me} run={run} onAnalyze={(o) => { setOffer(o); setTab("compliance"); }} />}
          {tab === "compliance" && <Compliance state={state} offer={offer} me={me} onGoSettle={() => setTab("liquidacao")} proveOnChain={proveOnChain} />}
          {tab === "liquidacao" && <Settlement state={state} offer={offer} me={me} settle={settle} />}
          {tab === "governanca" && <Governance state={state} run={run} refresh={refresh} />}
          {tab === "regras" && <RulesPage />}
        </>
      )}

      {log.length > 0 && (
        <aside className="glass mt-8 p-4">
          <p className="label mb-2">Transações desta sessão</p>
          <ul className="space-y-2 text-sm">
            {log.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3">
                <span className={l.status === "ok" ? "text-pass" : l.status === "fail" ? "text-cherry" : "text-smoke"}>
                  {l.status === "ok" ? "✓" : l.status === "fail" ? "✕" : "…"}
                </span>
                <span>{l.label}</span>
                {l.hash && <TxLink hash={l.hash} />}
                {l.message && <span className="text-smoke">{l.message}</span>}
              </li>
            ))}
          </ul>
        </aside>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</main>;
}
