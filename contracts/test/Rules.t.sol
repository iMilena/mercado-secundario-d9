// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {BaseSetup} from "./BaseSetup.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";

/// Bloco 1 e 2 do manual: cada regra isolada, combinações (prioridade) e fronteiras exatas.
contract RulesTest is BaseSetup {
    // ---------- caminho feliz ----------

    function test_HappyPath_AllRulesPass() public view {
        bytes32[5] memory codes = compliance.evaluateAll(sellerA, buyerB, 20);
        for (uint256 i = 0; i < 5; i++) assertEq(codes[i], OK);
        (bool ok, bytes32 code) = compliance.checkTransfer(sellerA, buyerB, 20);
        assertTrue(ok);
        assertEq(code, OK);
    }

    // ---------- regras isoladas ----------

    function test_Rule0_AttestationExpired() public {
        vm.prank(admin);
        attestation.expireNow();
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_ATTESTATION_EXPIRED"));
        token.transfer(buyerB, 1);
    }

    function test_Rule0_AttestationVolumeBelowSupply() public {
        vm.prank(admin);
        attestation.publishAttestation("Custodiante Ficticio", 999, uint64(block.timestamp + 1 days), bytes32(0));
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_ATTESTATION_EXPIRED"));
        token.transfer(buyerB, 1);
    }

    function test_Rule0_AttestationBoundary_ValidUntilInclusive() public {
        uint64 until = uint64(block.timestamp + 100);
        vm.prank(admin);
        attestation.publishAttestation("Custodiante Ficticio", 1_000, until, bytes32(0));

        vm.warp(until); // no instante exato ainda vale
        vm.prank(sellerA);
        token.transfer(buyerB, 1);

        vm.warp(until + 1); // 1 segundo depois, bloqueia
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_ATTESTATION_EXPIRED"));
        token.transfer(buyerB, 1);
    }

    function test_Rule1_SenderRevoked() public {
        vm.prank(admin);
        identity.revokeWallet(sellerA);
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_SENDER_NOT_ELIGIBLE"));
        token.transfer(buyerB, 1);
    }

    function test_Rule1_SenderRestrictedJurisdiction() public {
        vm.prank(admin);
        identity.setWallet(sellerA, IdentityRegistry.Status.APPROVED, 9, 0);
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_SENDER_JURISDICTION"));
        token.transfer(buyerB, 1);
    }

    function test_Rule2_BuyerRevoked() public {
        vm.prank(admin);
        identity.revokeWallet(buyerB);
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_BUYER_REVOKED"));
        token.transfer(buyerB, 1);
    }

    function test_Rule2_BuyerPendingAndUnregistered() public {
        vm.startPrank(sellerA);
        vm.expectRevert(_blocked("ERR_BUYER_NOT_APPROVED"));
        token.transfer(pendingF, 1);
        vm.expectRevert(_blocked("ERR_BUYER_NOT_APPROVED"));
        token.transfer(makeAddr("desconhecida"), 1);
        vm.stopPrank();
    }

    function test_Rule2_BuyerRestrictedJurisdiction() public {
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_BUYER_JURISDICTION"));
        token.transfer(restrictedE, 1);
    }

    function test_Rule3_LockupBoundaries() public {
        vm.warp(unlockD - 1); // 1 segundo antes: bloqueia
        vm.prank(lockedD);
        vm.expectRevert(_blocked("ERR_LOCKUP_ACTIVE"));
        token.transfer(buyerB, 1);

        vm.warp(unlockD); // no instante exato: libera
        vm.prank(lockedD);
        token.transfer(buyerB, 1);

        vm.warp(unlockD + 1); // depois: libera
        vm.prank(lockedD);
        token.transfer(buyerB, 1);
        assertEq(token.balanceOf(buyerB), 102);
    }

    function test_Rule4_Concentration_200Passes_201Reverts() public {
        address fresh = makeAddr("nova_aprovada");
        vm.prank(admin);
        identity.setWallet(fresh, IdentityRegistry.Status.APPROVED, 1, 0);

        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_CONCENTRATION_LIMIT"));
        token.transfer(fresh, 201); // 201 * 10000 > 1000 * 2000

        vm.prank(sellerA);
        token.transfer(fresh, 200); // exatamente 20%
        assertEq(token.balanceOf(fresh), 200);
    }

    function test_Rule4_NearLimitWalletC() public {
        vm.prank(sellerA);
        token.transfer(nearLimitC, 10); // 190 + 10 = 200 → passa
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_CONCENTRATION_LIMIT"));
        token.transfer(nearLimitC, 1); // 201 → reverte
    }

    // ---------- combinações: a ordem 0→4 decide o código ----------

    function test_Combined_PriorityIsDeterministic() public {
        // D (em carência) → E (jurisdição restrita) com 500 cotas: falham regras 2, 3 e 4
        bytes32[5] memory codes = compliance.evaluateAll(lockedD, restrictedE, 500);
        assertEq(codes[0], OK);
        assertEq(codes[1], OK);
        assertEq(codes[2], "ERR_BUYER_JURISDICTION");
        assertEq(codes[3], "ERR_LOCKUP_ACTIVE");
        assertEq(codes[4], "ERR_CONCENTRATION_LIMIT");
        (, bytes32 first) = compliance.checkTransfer(lockedD, restrictedE, 500);
        assertEq(first, "ERR_BUYER_JURISDICTION");

        // Vencendo o lastro, a regra 0 passa na frente de todas
        vm.prank(admin);
        attestation.expireNow();
        (, first) = compliance.checkTransfer(lockedD, restrictedE, 500);
        assertEq(first, "ERR_ATTESTATION_EXPIRED");
    }

    function test_Combined_SenderBeforeBuyer() public {
        vm.prank(admin);
        identity.revokeWallet(buyerB);
        (, bytes32 first) = compliance.checkTransfer(pendingF, buyerB, 1);
        assertEq(first, "ERR_SENDER_NOT_ELIGIBLE");
    }

    // ---------- emissão e permissões ----------

    function test_Mint_RequiresBackingAndEligibleRecipient() public {
        vm.startPrank(admin);
        vm.expectRevert(_blocked("ERR_ATTESTATION_EXPIRED"));
        token.mint(sellerA, 1); // supply já é 1.000 = volume atestado

        attestation.publishAttestation("Custodiante Ficticio", 2_000, uint64(block.timestamp + 1 days), bytes32(0));
        vm.expectRevert(_blocked("ERR_BUYER_NOT_APPROVED"));
        token.mint(pendingF, 1);
        vm.stopPrank();
    }

    function test_OnlyRolesCanGovern() public {
        vm.startPrank(sellerA);
        vm.expectRevert();
        identity.approveWallet(sellerA);
        vm.expectRevert();
        token.mint(sellerA, 1);
        vm.expectRevert();
        attestation.expireNow();
        vm.expectRevert();
        compliance.setMaxConcentrationBps(10_000);
        vm.stopPrank();
    }
}
