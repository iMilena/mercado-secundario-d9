// Teste ponta a ponta contra o anvil local (rode o deploy antes). Pulado se o anvil não estiver no ar.
import { describe, expect, it } from "vitest";
import { createPublicClient, createWalletClient, http } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { secondaryMarketAbi, identityRegistryAbi, complianceModuleAbi, permissionedQuotaTokenAbi } from "./abis";
import { explainError, decodeCode } from "./rules";
import dep from "./deployments/31337.json";

const rpc = http("http://127.0.0.1:8545");
const pub = createPublicClient({ chain: foundry, transport: rpc });
const acct = (i: number) => mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: i });
const gov = createWalletClient({ account: acct(0), chain: foundry, transport: rpc });
const B = acct(2);
const up = await pub.getChainId().then(() => true).catch(() => false);

describe.skipIf(!up)("cenário do guia na blockchain local", () => {
  it("B revogada é barrada com a frase oficial; reaprovada liquida uma única vez", async () => {
    const market = { address: dep.secondaryMarket as `0x${string}`, abi: secondaryMarketAbi };
    const identity = { address: dep.identityRegistry as `0x${string}`, abi: identityRegistryAbi };
    const offers = (await pub.readContract({ ...market, functionName: "getOffers" })) as { id: bigint; amount: bigint; status: number; seller: `0x${string}` }[];
    const offer = offers.find((o) => o.amount === 20n && o.status === 0)!;
    expect(offer).toBeDefined();

    await pub.waitForTransactionReceipt({ hash: await gov.writeContract({ ...identity, functionName: "revokeWallet", args: [B.address] }) });
    const codes = (await pub.readContract({ address: dep.complianceModule as `0x${string}`, abi: complianceModuleAbi, functionName: "evaluateAll", args: [offer.seller, B.address, 20n] })) as `0x${string}`[];
    expect(codes.map(decodeCode)).toEqual(["OK", "OK", "ERR_BUYER_REVOKED", "OK", "OK"]);

    const err = await pub.simulateContract({ ...market, functionName: "settleOffer", args: [offer.id], account: B }).catch((e) => e);
    expect(explainError(err)).toEqual({ code: "ERR_BUYER_REVOKED", message: "A carteira compradora precisa de nova aprovação" });

    await pub.waitForTransactionReceipt({ hash: await gov.writeContract({ ...identity, functionName: "approveWallet", args: [B.address] }) });
    const before = await pub.readContract({ address: dep.token as `0x${string}`, abi: permissionedQuotaTokenAbi, functionName: "balanceOf", args: [B.address] });
    const bw = createWalletClient({ account: B, chain: foundry, transport: rpc });
    const { request } = await pub.simulateContract({ ...market, functionName: "settleOffer", args: [offer.id], account: B });
    const rc = await pub.waitForTransactionReceipt({ hash: await bw.writeContract(request) });
    expect(rc.status).toBe("success");
    const after = await pub.readContract({ address: dep.token as `0x${string}`, abi: permissionedQuotaTokenAbi, functionName: "balanceOf", args: [B.address] });
    expect(after - before).toBe(20n);

    const again = await pub.simulateContract({ ...market, functionName: "settleOffer", args: [offer.id], account: B }).catch((e) => e);
    expect(explainError(again).code).toBe("OfferNotOpen");
  });
});
