// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {BaseSetup} from "./BaseSetup.sol";

/// Bloco 3 do manual: chamar o token DIRETAMENTE (sem site, sem mercado) não contorna a regra.
contract AntiBypassTest is BaseSetup {
    function test_DirectTransfer_ToRevokedReverts() public {
        vm.prank(admin);
        identity.revokeWallet(buyerB);
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_BUYER_REVOKED"));
        token.transfer(buyerB, 1);
    }

    function test_DirectTransferFrom_ToRestrictedReverts() public {
        vm.prank(sellerA);
        token.approve(buyerB, 50); // A autoriza B a mover suas cotas...
        vm.prank(buyerB);
        vm.expectRevert(_blocked("ERR_BUYER_JURISDICTION"));
        token.transferFrom(sellerA, restrictedE, 10); // ...mas B não consegue entregar para E
    }

    function test_DirectTransferFrom_FromLockedReverts() public {
        vm.prank(lockedD);
        token.approve(buyerB, 50);
        vm.prank(buyerB);
        vm.expectRevert(_blocked("ERR_LOCKUP_ACTIVE"));
        token.transferFrom(lockedD, buyerB, 10);
    }

    function test_BalancesUntouchedAfterBlockedAttempts() public {
        vm.prank(admin);
        identity.revokeWallet(buyerB);
        vm.prank(sellerA);
        vm.expectRevert(_blocked("ERR_BUYER_REVOKED"));
        token.transfer(buyerB, 5);
        assertEq(token.balanceOf(sellerA), 600);
        assertEq(token.balanceOf(buyerB), 100);
        assertEq(token.totalSupply(), 1_000);
    }
}
