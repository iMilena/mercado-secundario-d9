// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {AttestationRegistry} from "../src/AttestationRegistry.sol";
import {ComplianceModule} from "../src/ComplianceModule.sol";
import {PermissionedQuotaToken} from "../src/PermissionedQuotaToken.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";

/// @dev Cenário comum a todos os testes: supply de 1.000 cotas, limite de 20% = 200 cotas.
abstract contract BaseSetup is Test {
    IdentityRegistry identity;
    AttestationRegistry attestation;
    ComplianceModule compliance;
    PermissionedQuotaToken token;
    SecondaryMarket market;

    address admin = makeAddr("governanca");
    address sellerA = makeAddr("A_vendedora");
    address buyerB = makeAddr("B_compradora");
    address nearLimitC = makeAddr("C_perto_do_limite");
    address lockedD = makeAddr("D_em_carencia");
    address restrictedE = makeAddr("E_jurisdicao_restrita");
    address pendingF = makeAddr("F_nao_aprovada");

    uint64 unlockD;

    bytes32 constant OK = "OK";

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        unlockD = uint64(block.timestamp + 3 days);

        vm.startPrank(admin);
        identity = new IdentityRegistry(admin);
        attestation = new AttestationRegistry(admin);
        compliance = new ComplianceModule(admin, identity, attestation);
        token = new PermissionedQuotaToken(admin, compliance);
        compliance.bindToken(token);
        market = new SecondaryMarket(token);

        attestation.publishAttestation("Custodiante Ficticio", 1_000, uint64(block.timestamp + 30 days), keccak256("relatorio-v1"));

        identity.setWallet(sellerA, IdentityRegistry.Status.APPROVED, 1, 0);
        identity.setWallet(buyerB, IdentityRegistry.Status.APPROVED, 2, 0);
        identity.setWallet(nearLimitC, IdentityRegistry.Status.APPROVED, 1, 0);
        identity.setWallet(lockedD, IdentityRegistry.Status.APPROVED, 1, 0); // carência aplicada após o mint
        identity.setWallet(restrictedE, IdentityRegistry.Status.APPROVED, 9, 0);
        identity.setWallet(pendingF, IdentityRegistry.Status.PENDING, 1, 0);

        token.mint(sellerA, 600);
        token.mint(buyerB, 100);
        token.mint(nearLimitC, 190);
        token.mint(lockedD, 110); // supply total = 1.000
        identity.setWallet(lockedD, IdentityRegistry.Status.APPROVED, 1, unlockD);
        vm.stopPrank();
    }

    function _blocked(bytes32 code) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(PermissionedQuotaToken.TransferNotCompliant.selector, code);
    }

    function _offer(address seller, uint256 amount) internal returns (uint256 id) {
        vm.startPrank(seller);
        token.approve(address(market), amount);
        id = market.createOffer(amount, 75_000, 1 days, 100, true);
        vm.stopPrank();
    }
}
