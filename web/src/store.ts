import { useCallback, useEffect, useState } from "react";
import type { Abi, Address, Hash, TransactionReceipt, WalletClient } from "viem";
import { publicClient, deployment } from "./chain";
import {
  attestationRegistryAbi,
  complianceModuleAbi,
  identityRegistryAbi,
  permissionedQuotaTokenAbi,
  secondaryMarketAbi,
} from "./abis";

export type Offer = {
  id: bigint;
  seller: Address;
  buyer: Address;
  amount: bigint;
  unitPriceCents: bigint;
  spreadBps: number;
  buyerPaysSpread: boolean;
  createdAt: bigint;
  expiresAt: bigint;
  status: number; // 0 aberta · 1 liquidada · 2 cancelada · 3 expirada
};

export type WalletRow = {
  address: Address;
  status: number;
  jurisdiction: number;
  unlockTimestamp: bigint;
  balance: bigint;
};

export type Attestation = {
  issuerLabel: string;
  attestedVolume: bigint;
  issuedAt: bigint;
  validUntil: bigint;
  proofHash: string;
};

export type ChainState = {
  now: bigint; // relógio da blockchain (timestamp do último bloco)
  offers: Offer[];
  wallets: WalletRow[];
  attestation: Attestation;
  attestationValid: boolean;
  totalSupply: bigint;
  maxConcentrationBps: number;
  allowedJurisdictions: Record<number, boolean>;
};

const d = deployment!;
export const C = {
  identity: { address: d?.identityRegistry, abi: identityRegistryAbi },
  attestation: { address: d?.attestationRegistry, abi: attestationRegistryAbi },
  compliance: { address: d?.complianceModule, abi: complianceModuleAbi },
  token: { address: d?.token, abi: permissionedQuotaTokenAbi },
  market: { address: d?.secondaryMarket, abi: secondaryMarketAbi },
} as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (c: { address: Address; abi: Abi }, functionName: string, args: unknown[] = []): Promise<any> =>
  publicClient.readContract({ ...c, functionName, args });

export async function loadState(): Promise<ChainState> {
  const [block, offers, att, supply, bps, addrs, j1, j2, j9] = await Promise.all([
    publicClient.getBlock(),
    read(C.market, "getOffers"),
    read(C.attestation, "current"),
    read(C.token, "totalSupply"),
    read(C.compliance, "maxConcentrationBps"),
    read(C.identity, "registeredWallets"),
    read(C.identity, "allowedJurisdiction", [1]),
    read(C.identity, "allowedJurisdiction", [2]),
    read(C.identity, "allowedJurisdiction", [9]),
  ]);
  const [valid, wallets] = await Promise.all([
    read(C.attestation, "isAttestationValid", [supply]),
    Promise.all(
      (addrs as Address[]).map(async (address) => {
        const [w, balance] = await Promise.all([read(C.identity, "getWallet", [address]), read(C.token, "balanceOf", [address])]);
        return { address, status: w.status, jurisdiction: w.jurisdiction, unlockTimestamp: w.unlockTimestamp, balance } as WalletRow;
      }),
    ),
  ]);
  return {
    now: block.timestamp,
    offers: [...(offers as Offer[])].reverse(),
    wallets,
    attestation: att as Attestation,
    attestationValid: valid,
    totalSupply: supply,
    maxConcentrationBps: Number(bps),
    allowedJurisdictions: { 1: j1, 2: j2, 9: j9 },
  };
}

export function useChainState() {
  const [state, setState] = useState<ChainState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      setState(await loadState());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message.split("\n")[0] : String(e));
    }
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh]);
  return { state, error, refresh };
}

/** Simula (para pegar o motivo exato de um bloqueio antes de gastar gás), envia e espera o recibo. */
export async function sendTx(
  wallet: WalletClient,
  c: { address: Address; abi: Abi },
  functionName: string,
  args: unknown[] = [],
): Promise<{ hash: Hash; receipt: TransactionReceipt }> {
  const { request } = await publicClient.simulateContract({ ...c, functionName, args, account: wallet.account! });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash = await wallet.writeContract(request as any);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  return { hash, receipt };
}

/** Envia SEM simular: útil para provar que o bloqueio vem do contrato, não da tela. */
export async function sendRawTx(
  wallet: WalletClient,
  c: { address: Address; abi: Abi },
  functionName: string,
  args: unknown[] = [],
): Promise<{ hash: Hash; receipt: TransactionReceipt }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash = await wallet.writeContract({ ...c, functionName, args, account: wallet.account!, chain: wallet.chain, gas: 500_000n } as any);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  return { hash, receipt };
}
