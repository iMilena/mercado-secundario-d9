// Conexão com a blockchain.
//  • 31337 (anvil local): 7 carteiras de teste embutidas — troque de papel sem MetaMask.
//  • 11155111 (Sepolia): leitura pública sem carteira; para assinar, conecte a MetaMask.

import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  custom,
  http,
  type Account,
  type Address,
  type Chain,
  type WalletClient,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { foundry, sepolia } from "viem/chains";

type Deployment = {
  chainId: number;
  identityRegistry: Address;
  attestationRegistry: Address;
  complianceModule: Address;
  token: Address;
  secondaryMarket: Address;
  wallets: Record<"GOV" | "A" | "B" | "C" | "D" | "E" | "F", Address>;
};

const files = import.meta.glob<Deployment>("./deployments/*.json", { eager: true, import: "default" });
const deployments = Object.fromEntries(Object.values(files).map((d) => [d.chainId, d]));

export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
export const deployment: Deployment | undefined = deployments[CHAIN_ID];
export const chain: Chain = CHAIN_ID === sepolia.id ? sepolia : foundry;
export const isLocal = CHAIN_ID === foundry.id;

const rpc =
  import.meta.env.VITE_RPC_URL || (isLocal ? "http://127.0.0.1:8545" : "https://ethereum-sepolia-rpc.publicnode.com");

export const publicClient = createPublicClient({ chain, transport: http(rpc) });
export const testClient = createTestClient({ chain: foundry, mode: "anvil", transport: http(rpc) });

export const explorerTx = (hash: string) => (isLocal ? null : `https://sepolia.etherscan.io/tx/${hash}`);
export const explorerAddress = (addr: string) => (isLocal ? null : `https://sepolia.etherscan.io/address/${addr}`);

// Rótulos didáticos das carteiras do seed
export const WALLET_LABELS: Record<string, string> = {
  GOV: "Governança",
  A: "Carteira A · vendedora",
  B: "Carteira B · compradora (revogável)",
  C: "Carteira C · perto do limite",
  D: "Carteira D · em carência",
  E: "Carteira E · jurisdição restrita",
  F: "Carteira F · não aprovada",
};

export function labelOf(addr?: string): string | undefined {
  if (!addr || !deployment) return undefined;
  const key = Object.entries(deployment.wallets).find(([, a]) => a.toLowerCase() === addr.toLowerCase())?.[0];
  return key ? WALLET_LABELS[key] : undefined;
}

// ---- carteiras de teste locais (mnemônico público do anvil; só existem na rede local) ----
const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
export const localActors = (["GOV", "A", "B", "C", "D", "E", "F"] as const).map((key, i) => ({
  key,
  label: WALLET_LABELS[key],
  account: mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: i }) as Account,
}));

export function localWallet(account: Account): WalletClient {
  return createWalletClient({ account, chain, transport: http(rpc) });
}

// ---- MetaMask (Sepolia) ----
declare global {
  interface Window {
    ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
  }
}

export async function connectInjected(): Promise<WalletClient> {
  if (!window.ethereum) throw new Error("MetaMask não encontrada neste navegador.");
  const temp = createWalletClient({ chain, transport: custom(window.ethereum) });
  const [address] = await temp.requestAddresses();
  try {
    await temp.switchChain({ id: chain.id });
  } catch {
    /* usuário pode trocar manualmente */
  }
  return createWalletClient({ account: address, chain, transport: custom(window.ethereum) });
}
