# Transferência que só passa se puder · Desafio 09

Mercado secundário de **cotas fictícias** em que cada transferência só acontece se as regras forem cumpridas, **mesmo que alguém chame o contrato diretamente, sem passar pelo site**.

> A ideia em 3 frases
> 1. As regras moram **dentro do token** (`_update`), o caminho obrigatório de `transfer`, `transferFrom` e do mercado. Esconder um botão não muda nada.
> 2. As verificações rodam **sempre na mesma ordem (0 → 4)**; a primeira que falha vira o motivo exibido, então a mesma situação sempre gera a mesma resposta.
> 3. A liquidação **revalida tudo no bloco da execução** e marca a oferta como liquidada **antes** de mover as cotas: uma aprovação revogada 1 segundo antes bloqueia, e ninguém liquida a mesma oferta duas vezes.

---

## 1. As regras

| Ordem | Regra | Fronteira exata | Código devolvido |
|---|---|---|---|
| 0 | **Lastro** | `agora ≤ validUntil` e `supply ≤ volume atestado` | `ERR_ATTESTATION_EXPIRED` |
| 1 | **Vendedor** | status = Aprovada e jurisdição permitida (J1, J2) | `ERR_SENDER_NOT_ELIGIBLE` · `ERR_SENDER_JURISDICTION` |
| 2 | **Comprador** | status = Aprovada e jurisdição permitida (J1, J2) | `ERR_BUYER_REVOKED` · `ERR_BUYER_NOT_APPROVED` · `ERR_BUYER_JURISDICTION` |
| 3 | **Carência** | `agora ≥ unlockTimestamp` do vendedor (`unlock − 1s` bloqueia, `unlock` libera) | `ERR_LOCKUP_ACTIVE` |
| 4 | **Concentração** | `(saldo + cotas) × 10000 ≤ supply × 2000` (máx. 20%). Supply 1.000: **200 passa, 201 bloqueia** | `ERR_CONCENTRATION_LIMIT` |

Unidades: cotas inteiras (`decimals = 0`), tempo em segundos Unix (relógio da blockchain), percentuais em *basis points* (`2000 = 20,00%`).

Quando a transferência é barrada, o contrato reverte com um erro único e legível: `TransferNotCompliant("ERR_BUYER_REVOKED")`. A interface traduz o código em uma frase e uma orientação, sem exibir dados pessoais.

### Matriz de decisões

| Situação (entrada) | Regra | Código | Mensagem para o usuário |
|---|---|---|---|
| A vende 20 cotas para B, tudo em ordem | — | `OK` | Transferência executada |
| Governança revoga B **depois** de B ver a oferta | 2 | `ERR_BUYER_REVOKED` | **A carteira compradora precisa de nova aprovação** |
| F (cadastrada, pendente) tenta comprar | 2 | `ERR_BUYER_NOT_APPROVED` | A carteira compradora ainda não foi aprovada |
| E (jurisdição J9) tenta comprar | 2 | `ERR_BUYER_JURISDICTION` | A jurisdição da carteira compradora não é permitida |
| D vende 1 segundo antes do fim da carência | 3 | `ERR_LOCKUP_ACTIVE` | As cotas do vendedor ainda estão em período de carência |
| D vende no instante exato do fim da carência | — | `OK` | Transferência executada |
| Carteira nova recebe 200 de 1.000 cotas | — | `OK` | Transferência executada |
| Carteira nova recebe 201 de 1.000 cotas | 4 | `ERR_CONCENTRATION_LIMIT` | A compra deixaria o comprador com mais de 20% das cotas |
| Atestação de lastro vencida | 0 | `ERR_ATTESTATION_EXPIRED` | A atestação de lastro venceu ou não cobre as cotas em circulação |
| D (carência) → E (J9) com 500 cotas: regras 2, 3 e 4 falham | 2 | `ERR_BUYER_JURISDICTION` | (vence a de menor ordem) |
| Mesmo caso acima + lastro vencido | 0 | `ERR_ATTESTATION_EXPIRED` | (regra 0 passa na frente) |

Cada linha tem um teste Foundry correspondente (seção 5).

---

## 2. Arquitetura

```mermaid
flowchart LR
  UI[Interface web<br/>React + viem] -->|lê e assina| M[SecondaryMarket]
  UI --> G[Governança]
  G --> IR[IdentityRegistry<br/>quem pode negociar]
  G --> AR[AttestationRegistry<br/>lastro fictício]
  M -->|revalida no aceite| CM[ComplianceModule<br/>regras 0→4]
  M -->|transferFrom| T[PermissionedQuotaToken<br/>ERC-20]
  T -->|_update chama em TODA transferência| CM
  CM --> IR
  CM --> AR
```

| Contrato | Papel (AccessControl) | O que faz |
|---|---|---|
| `IdentityRegistry.sol` | `REGISTRAR_ROLE` | Cadastra carteira (status, jurisdição, carência), revoga e reaprova em 1 clique. Só endereços e estados técnicos: **zero dados pessoais**. |
| `AttestationRegistry.sol` | `ATTESTER_ROLE` | Publica a atestação fictícia de lastro (emissor, volume, validade, hash do relatório) e permite simular o vencimento. |
| `ComplianceModule.sol` | `COMPLIANCE_ADMIN` | Avalia as regras. `checkTransfer` devolve o primeiro código que falha; `evaluateAll` devolve as 5 respostas para a tela. |
| `PermissionedQuotaToken.sol` | `ISSUER_ROLE` | ERC-20 com `_update` sobrescrito: **toda** transferência entre carteiras passa pelo `ComplianceModule`. Emissão exige lastro e destinatário aprovado. |
| `SecondaryMarket.sol` | — (`ReentrancyGuard`) | `createOffer`, `cancelOffer`, `quoteOffer`, `settleOffer`, `getOffers`. Padrão *Checks-Effects-Interactions*. |

**Fonte de confiança do lastro:** a carteira que detém `ATTESTER_ROLE`. O contrato não audita o ativo do mundo real; ele garante que nada se mova quando a declaração vence ou não cobre o supply.

### Estados da oferta

```
ABERTA ──settleOffer──▶ LIQUIDADA   (uma única vez; revalida as regras no bloco)
   │ ──cancelOffer───▶ CANCELADA    (somente o vendedor)
   └─ prazo passou ──▶ EXPIRADA     (calculado na leitura; não aceita liquidação)
```

### Memória de cálculo (preço, custo e quem paga)

```
bruto           = cotas × preço por cota
spread          = bruto × spreadBps / 10000      (spread definido na oferta, máx. 10%)
penalidade      = 0                              (cancelar antes do aceite é gratuito)
comprador paga  = bruto + spread   se "comprador paga o spread"   ·   bruto            caso contrário
vendedor recebe = bruto            se "comprador paga o spread"   ·   bruto − spread   caso contrário
```

Exemplo do cenário do guia: 20 cotas × R$ 750,00 = **R$ 15.000,00**; spread 1% pago pelo comprador = R$ 150,00; comprador paga **R$ 15.150,00**; vendedor recebe R$ 15.000,00.
Os valores em reais são fictícios. On-chain só as **cotas** mudam de carteira; o pagamento fica fora do escopo.

---

## 3. Rodar localmente (5 minutos, sem MetaMask)

Pré-requisitos: [Foundry](https://book.getfoundry.sh/getting-started/installation) e Node.js 20+.

```bash
git clone --recurse-submodules <url-deste-repositório>
cd mercado-secundario-d9

# Terminal 1: blockchain local
anvil

# Terminal 2: publica os 5 contratos + cenário de teste
cd contracts
forge script script/DeployAndSeed.s.sol --rpc-url http://127.0.0.1:8545 --broadcast

# Terminal 2: interface
cd ../web
npm install
npm run dev          # abre em http://localhost:5173
```

Na rede local, o seletor **"Atuando como"** no topo troca entre 7 carteiras de teste (contas públicas padrão do anvil). Assim dá para ser Governança, vendedor e comprador sem instalar nada.

> Se já clonou sem `--recurse-submodules`: `git submodule update --init --recursive`.
> Para recomeçar do zero, reinicie o `anvil` e rode o script de novo.

### Cenário pronto (seed)

Supply de **1.000 cotas**, logo o limite de concentração é de **200 cotas por carteira**.

| Carteira | Situação | Saldo |
|---|---|---|
| Governança | Detém os papéis REGISTRAR, ATTESTER, ISSUER e COMPLIANCE_ADMIN | 0 |
| A · vendedora | Aprovada, J1 | 600 (as cotas ofertadas ficam na carteira até a liquidação) |
| B · compradora | Aprovada, J2, **revogável ao vivo** | 100 |
| C · perto do limite | Aprovada, J1 | 190 (só pode receber mais 10) |
| D · em carência | Aprovada, J1, carência de 3 dias | 110 |
| E · jurisdição restrita | Aprovada, mas em J9 | 0 |
| F · não aprovada | Cadastrada como pendente | 0 |

Ofertas iniciais: **#1** A vende 20 cotas a R$ 750 (24h, spread 1% pago pelo comprador) · **#2** A vende 50 a R$ 800 (12h, 1,5% pago pelo vendedor) · **#3** A vende 15 a R$ 720 (1h) · **#4** D vende 30 (bloqueada pela carência).

Tudo isso pode ser criado, alterado ou revogado pela interface: aba **Governança** (carteiras, emissão, lastro, jurisdições) e botão **+ Nova oferta**.

---

## 4. Roteiro de demonstração (3 minutos)

1. **Ofertas** como *Carteira B* → "Analisar" a oferta #1 (20 cotas). As 5 verificações ficam verdes.
2. Troque para *Governança* → aba **Governança** → "Revogar" na Carteira B.
3. Volte para *Carteira B* → **Compliance** da oferta #1. A regra 2 bloqueia com **"A carteira compradora precisa de nova aprovação"** e "Revalidação executada no aceite. Saldos mantidos íntegros."
4. Clique **"Enviar a liquidação mesmo assim"**: a transação é enviada sem o filtro da tela e o **contrato** a reverte (`ERR_BUYER_REVOKED`). Prova de que a regra não é só visual.
5. Reaprove B → **Liquidação**: memória de cálculo → "Executar liquidação". Comprovante com saldos antes/depois e conservação confirmada. Clicar de novo falha: a oferta só liquida uma vez.
6. Extras: como *Carteira C*, analise a oferta #3 (estoura os 20%); como *B*, analise a #4 de D (carência); em Governança, "Avançar +3 dias" e veja a carência liberar; "Simular vencimento" da atestação trava tudo (regra 0).

---

## 5. Testes

### Contratos (Foundry)

```bash
cd contracts
forge test -vvv
```

**31 testes, todos passando**, organizados como o desafio pede:

| Arquivo | O que prova |
|---|---|
| `test/Rules.t.sol` | Cada regra isolada; combinações com prioridade determinística; fronteiras exatas: **200 passa / 201 reverte**, carência em **unlock − 1s (reverte), unlock (passa), unlock + 1s (passa)**, atestação no último segundo válido; emissão exige lastro; só papéis autorizados governam. |
| `test/AntiBypass.t.sol` | `token.transfer` e `token.transferFrom` chamados **diretamente**, fora do mercado, para carteira revogada, restrita e em carência: sempre revertem e os saldos não mudam. |
| `test/Market.t.sol` | Cenário do guia (B revogada entre oferta e aceite → reverte e mantém saldos; reaprovada → liquida); dupla liquidação; cancelamento; expiração com `vm.warp`; autocompra; validações; memória de cálculo. |
| `test/invariant/MarketInvariant.t.sol` | **Fuzzing por sequências de ações** (criar, aceitar, cancelar, transferir direto, revogar/aprovar, avançar tempo; 256 sequências × 40 chamadas) provando 3 invariantes: **(a)** soma dos saldos = supply, nunca surgem cotas extras; **(b)** toda oferta liquidada no máximo 1 vez; **(c)** nenhuma transferência válida entregou cotas a destinatário inelegível. |

### Interface (Vitest)

```bash
cd web
npm test
```

Testa a tradução de códigos (incluindo a frase exata do desafio), a prioridade 0→4 e a formatação da memória de cálculo. Com o `anvil` e o deploy no ar, roda também um teste **ponta a ponta** (`smoke.e2e.test.ts`) que executa o cenário do guia na blockchain local. Sem o anvil, esse teste é pulado.

---

## 6. Publicar na testnet Sepolia

```bash
cd contracts
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
export ETHERSCAN_API_KEY=...          # para verificar o código no explorer
export PRIVATE_KEY=0x...              # carteira de TESTE com Sepolia ETH (nunca commitar)
# opcional: endereços MetaMask para B..F
export WALLET_B=0x... WALLET_C=0x...

forge script script/DeployAndSeed.s.sol --rpc-url sepolia --broadcast --verify
```

O script grava os endereços em `web/src/deployments/11155111.json`. Depois:

```bash
cd ../web
echo "VITE_CHAIN_ID=11155111" > .env.local
npm run dev
```

Na Sepolia a interface lê os contratos **sem carteira conectada** (visualização pública) e pede a MetaMask para assinar. Cada transação ganha link para o `sepolia.etherscan.io`.

| Contrato | Endereço Sepolia |
|---|---|
| IdentityRegistry | *preencher após o deploy* |
| AttestationRegistry | *preencher após o deploy* |
| ComplianceModule | *preencher após o deploy* |
| PermissionedQuotaToken | *preencher após o deploy* |
| SecondaryMarket | *preencher após o deploy* |

---

## 7. Limites e o que esta demonstração **não** é

- **Não é certificação regulatória.** A arquitetura se inspira no ERC-3643 (registro de identidade + módulo de compliance), mas implementar um padrão não autoriza a oferta de nenhum ativo real.
- Jurisdições (J1, J2, J9), carteiras, preços e lastro são **fictícios**. A blockchain guarda apenas endereços e estados técnicos; documentos ficam fora da cadeia (só o hash do relatório de lastro é registrado).
- O pagamento em reais **não** é liquidado on-chain. Uma evolução natural é a entrega contra pagamento com um token de liquidação.
- Não há pausa de emergência (`PAUSER_ROLE`) nesta versão; a atestação vencida já funciona como trava geral.
- As contas de teste da rede local usam o mnemônico público do anvil e **só** servem para a rede local.

## 8. Estrutura

```
contracts/   Solidity 0.8.24 · Foundry · OpenZeppelin Contracts v5.1.0 (submódulo fixado na tag)
  src/       os 5 contratos
  test/      testes de regra, anti-bypass, mercado e invariantes
  script/    DeployAndSeed.s.sol (deploy + cenário de demonstração)
web/         TypeScript · React · Vite · viem v2 · Tailwind CSS
  src/rules.ts         matriz código → mensagem (testada)
  src/abis.ts          gerado de contracts/out (npm run abis)
  src/deployments/     endereços gravados pelo script de deploy
```

## Licenças

Código deste repositório: **MIT** (ver `LICENSE`). Dependências, todas permissivas: OpenZeppelin Contracts v5.1.0 (MIT), forge-std (MIT/Apache-2.0), viem (MIT), React (MIT), Vite (MIT), Tailwind CSS (MIT), Vitest (MIT).

## Declaração de uso de IA

Ferramentas de IA generativa apoiaram a escrita dos contratos, dos testes e da interface. Todo o código foi revisado e validado pela equipe, e a suíte de testes acima é a evidência do comportamento.
