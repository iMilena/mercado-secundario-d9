// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {AttestationRegistry} from "../src/AttestationRegistry.sol";
import {ComplianceModule} from "../src/ComplianceModule.sol";
import {PermissionedQuotaToken} from "../src/PermissionedQuotaToken.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";

/// @notice Publica os 5 contratos e prepara o cenário de demonstração.
///
/// Local (anvil):   forge script script/DeployAndSeed.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
///   → usa as contas de teste padrão do anvil (mnemônico público "test test ... junk").
///
/// Sepolia:         PRIVATE_KEY=0x... forge script script/DeployAndSeed.s.sol --rpc-url sepolia --broadcast --verify
///   → a carteira do PRIVATE_KEY é a Governança E a Carteira A (vendedora).
///   → B..F podem vir de WALLET_B..WALLET_F (endereços da MetaMask da banca/equipe).
///
/// Carteiras sintéticas:
///   A vendedora aprovada (600) · B compradora aprovada e revogável (100) · C perto do limite (190)
///   D em carência por 3 dias (110) · E jurisdição restrita J9 · F cadastrada sem aprovação
///   Supply = 1.000 cotas → limite de concentração 20% = 200 cotas por carteira.
contract DeployAndSeed is Script {
    string constant MNEMONIC = "test test test test test test test test test test test junk";

    IdentityRegistry identity;
    AttestationRegistry attestation;
    ComplianceModule compliance;
    PermissionedQuotaToken token;
    SecondaryMarket market;

    function run() external {
        bool local = block.chainid == 31337;
        uint256 adminKey = local ? vm.deriveKey(MNEMONIC, 0) : vm.envUint("PRIVATE_KEY");
        uint256 sellerKey = local ? vm.deriveKey(MNEMONIC, 1) : adminKey;
        address admin = vm.addr(adminKey);
        address A = vm.addr(sellerKey);
        address B = _wallet(local, 2, "WALLET_B");
        address C = _wallet(local, 3, "WALLET_C");
        address D = _wallet(local, 4, "WALLET_D");
        address E = _wallet(local, 5, "WALLET_E");
        address F = _wallet(local, 6, "WALLET_F");

        // 1) Governança: deploy + cadastro + lastro + emissão
        vm.startBroadcast(adminKey);
        identity = new IdentityRegistry(admin);
        attestation = new AttestationRegistry(admin);
        compliance = new ComplianceModule(admin, identity, attestation);
        token = new PermissionedQuotaToken(admin, compliance);
        compliance.bindToken(token);
        market = new SecondaryMarket(token);

        attestation.publishAttestation(
            "Custodiante Ficticio D9", 1_000, uint64(block.timestamp + 30 days), keccak256("relatorio-lastro-ficticio-v1")
        );

        identity.setWallet(A, IdentityRegistry.Status.APPROVED, 1, 0);
        identity.setWallet(B, IdentityRegistry.Status.APPROVED, 2, 0);
        identity.setWallet(C, IdentityRegistry.Status.APPROVED, 1, 0);
        identity.setWallet(D, IdentityRegistry.Status.APPROVED, 1, uint64(block.timestamp + 3 days));
        identity.setWallet(E, IdentityRegistry.Status.APPROVED, 9, 0);
        identity.setWallet(F, IdentityRegistry.Status.PENDING, 1, 0);

        token.mint(A, 600);
        token.mint(B, 100);
        token.mint(C, 190);
        token.mint(D, 110);
        vm.stopBroadcast();

        // 2) Vendedora A anuncia 3 ofertas (approve + createOffer)
        vm.startBroadcast(sellerKey);
        token.approve(address(market), 85);
        market.createOffer(20, 75_000, 24 hours, 100, true); // #1 cenário do guia: 20 cotas, R$ 750,00, 1% comprador
        market.createOffer(50, 80_000, 12 hours, 150, false); // #2 1,5% pago pelo vendedor
        market.createOffer(15, 72_000, 1 hours, 100, true); // #3 C comprando → estoura concentração
        vm.stopBroadcast();

        // 3) Só no anvil: D (em carência) também anuncia → bloqueio pela Regra 3 no aceite
        if (local) {
            vm.startBroadcast(vm.deriveKey(MNEMONIC, 4));
            token.approve(address(market), 30);
            market.createOffer(30, 74_000, 24 hours, 100, true);
            vm.stopBroadcast();
        }

        _writeDeployment(admin, A, B, C, D, E, F);
    }

    function _wallet(bool local, uint32 index, string memory envName) internal view returns (address) {
        if (local) return vm.addr(vm.deriveKey(MNEMONIC, index));
        return vm.envOr(envName, vm.addr(uint256(keccak256(abi.encodePacked("d9-carteira-teste-", envName)))));
    }

    function _writeDeployment(address admin, address A, address B, address C, address D, address E, address F) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "deployBlock", block.number);
        vm.serializeAddress(k, "identityRegistry", address(identity));
        vm.serializeAddress(k, "attestationRegistry", address(attestation));
        vm.serializeAddress(k, "complianceModule", address(compliance));
        vm.serializeAddress(k, "token", address(token));
        vm.serializeAddress(k, "secondaryMarket", address(market));

        string memory w = "wallets";
        vm.serializeAddress(w, "GOV", admin);
        vm.serializeAddress(w, "A", A);
        vm.serializeAddress(w, "B", B);
        vm.serializeAddress(w, "C", C);
        vm.serializeAddress(w, "D", D);
        vm.serializeAddress(w, "E", E);
        string memory walletsJson = vm.serializeAddress(w, "F", F);

        string memory json = vm.serializeString(k, "wallets", walletsJson);
        string memory path = string.concat("../web/src/deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
        console2.log("Enderecos gravados em", path);
        console2.log("SecondaryMarket:", address(market));
    }
}
