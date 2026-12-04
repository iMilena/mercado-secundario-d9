import { Card } from "./ui";
import { MESSAGES, RULES, type RuleCode } from "../rules";

const MATRIX: { input: string; code: RuleCode }[] = [
  { input: "A vende 20 cotas para B (tudo em ordem)", code: "OK" },
  { input: "Governança revoga B antes do aceite", code: "ERR_BUYER_REVOKED" },
  { input: "Compra por F (cadastrada, ainda pendente)", code: "ERR_BUYER_NOT_APPROVED" },
  { input: "Compra por E (jurisdição J9 restrita)", code: "ERR_BUYER_JURISDICTION" },
  { input: "D vende antes do fim da carência (unlock − 1s)", code: "ERR_LOCKUP_ACTIVE" },
  { input: "D vende no instante exato da carência (unlock)", code: "OK" },
  { input: "Carteira nova recebe 200 de 1.000 cotas (20%)", code: "OK" },
  { input: "Carteira nova recebe 201 de 1.000 cotas", code: "ERR_CONCENTRATION_LIMIT" },
  { input: "C (190 cotas) compra oferta de 15", code: "ERR_CONCENTRATION_LIMIT" },
  { input: "Atestação de lastro vencida", code: "ERR_ATTESTATION_EXPIRED" },
  { input: "D (carência) → E (J9) com 500 cotas: 3 regras falham", code: "ERR_BUYER_JURISDICTION" },
  { input: "Mesmas 3 falhas + lastro vencido", code: "ERR_ATTESTATION_EXPIRED" },
];

export function RulesPage() {
  return (
    <div className="space-y-5">
      <Card title="Como funciona, em 3 frases">
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>As regras moram <b>dentro do contrato do token</b> (função <span className="mono">_update</span>), que é o caminho obrigatório de <span className="mono">transfer</span>, <span className="mono">transferFrom</span> e do mercado. Esconder um botão do site não muda nada: quem chamar o contrato direto é barrado do mesmo jeito.</li>
          <li>As 5 verificações rodam <b>sempre na mesma ordem</b>. A primeira que falha vira o motivo exibido, então a mesma situação sempre gera a mesma resposta.</li>
          <li>A liquidação <b>verifica tudo de novo no bloco da execução</b> e marca a oferta como liquidada antes de mover as cotas: uma aprovação revogada 1 segundo antes bloqueia, e ninguém liquida a mesma oferta duas vezes.</li>
        </ol>
      </Card>

      <Card title="As regras, na ordem de avaliação">
        <table className="w-full text-sm">
          <thead className="label text-left"><tr><th className="py-2">Ordem</th><th>Regra</th><th>Fronteira exata</th><th>Códigos</th></tr></thead>
          <tbody>
            {RULES.map((r) => (
              <tr key={r.order} className="border-t border-white/5 align-top">
                <td className="py-3 mono">{r.order}</td>
                <td><b>{r.name}</b><br /><span className="text-xs text-smoke">{r.question}</span></td>
                <td className="text-xs text-smoke">
                  {["agora ≤ validUntil e supply ≤ volume atestado", "status = Aprovada e jurisdição J1/J2", "status = Aprovada e jurisdição J1/J2", "agora ≥ unlock (unlock − 1s bloqueia; unlock libera)", "(saldo + cotas) × 10000 ≤ supply × 2000 → 200 passa, 201 bloqueia"][r.order]}
                </td>
                <td className="mono text-xs">{Object.entries(MESSAGES).filter(([c, m]) => c !== "OK" && m.rule === r.order).map(([c]) => <div key={c}>{c}</div>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Matriz de decisões" subtitle="Entrada → código devolvido pelo contrato → mensagem para o usuário. Cada linha tem um teste Foundry correspondente.">
        <table className="w-full text-sm">
          <thead className="label text-left"><tr><th className="py-2">Situação</th><th>Código</th><th>Mensagem amigável</th></tr></thead>
          <tbody>
            {MATRIX.map((m) => (
              <tr key={m.input} className="border-t border-white/5">
                <td className="py-2">{m.input}</td>
                <td className={`mono text-xs ${m.code === "OK" ? "text-pass" : "text-cherry"}`}>{m.code}</td>
                <td className="text-smoke">{m.code === "OK" ? "Transferência executada" : MESSAGES[m.code].message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="O que esta demonstração NÃO é">
        <ul className="list-disc space-y-1 pl-5 text-sm text-smoke">
          <li>Não é certificação regulatória. Implementar um padrão (inspirado no ERC-3643) não autoriza a oferta de nenhum ativo real.</li>
          <li>Jurisdições, carteiras, preços e lastro são fictícios. Nenhum dado pessoal é gravado na blockchain, só endereços e estados técnicos.</li>
          <li>O pagamento em reais não é liquidado on-chain; a memória de cálculo mostra quanto cada parte pagaria.</li>
        </ul>
      </Card>
    </div>
  );
}
