// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {BaseSetup} from "./BaseSetup.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";

/// Bloco 4 do manual: oferta, aceite, cancelamento, expiração, dupla liquidação e o cenário do guia.
contract MarketTest is BaseSetup {
    /// Cenário oficial do desafio: A anuncia 20 cotas; B vê a oferta aprovada; B é revogada antes do aceite.
    function test_GuideScenario_BuyerRevokedBetweenOfferAndAcceptance() public {
        uint256 id = _offer(sellerA, 20);

        (bool okAtView,) = compliance.checkTransfer(sellerA, buyerB, 20);
        assertTrue(okAtView); // quando B vê a oferta, está tudo certo

        vm.prank(admin);
        identity.revokeWallet(buyerB); // aprovação muda antes do aceite

        vm.prank(buyerB);
        vm.expectRevert(_blocked("ERR_BUYER_REVOKED"));
        market.settleOffer(id);

        // Saldos íntegros e oferta continua aberta
        assertEq(token.balanceOf(sellerA), 600);
        assertEq(token.balanceOf(buyerB), 100);
        assertEq(uint8(market.getOffer(id).status), uint8(SecondaryMarket.OfferStatus.OPEN));

        // Reaprovada, a mesma oferta liquida normalmente
        vm.prank(admin);
        identity.approveWallet(buyerB);
        vm.prank(buyerB);
        market.settleOffer(id);
        assertEq(token.balanceOf(buyerB), 120);
    }

    function test_CannotSettleTwice() public {
        uint256 id = _offer(sellerA, 20);
        vm.prank(buyerB);
        market.settleOffer(id);

        vm.prank(buyerB);
        vm.expectRevert(SecondaryMarket.OfferNotOpen.selector);
        market.settleOffer(id);

        vm.prank(nearLimitC); // outro comprador também não consegue
        vm.expectRevert(SecondaryMarket.OfferNotOpen.selector);
        market.settleOffer(id);
        assertEq(token.balanceOf(buyerB), 120);
    }

    function test_Cancel_OnlySeller_ThenCannotSettle() public {
        uint256 id = _offer(sellerA, 20);
        vm.prank(buyerB);
        vm.expectRevert(SecondaryMarket.NotSeller.selector);
        market.cancelOffer(id);

        vm.prank(sellerA);
        market.cancelOffer(id);

        vm.prank(buyerB);
        vm.expectRevert(SecondaryMarket.OfferNotOpen.selector);
        market.settleOffer(id);
    }

    function test_Expiration() public {
        uint256 id = _offer(sellerA, 20);
        vm.warp(block.timestamp + 1 days); // último segundo válido
        assertEq(uint8(market.getOffer(id).status), uint8(SecondaryMarket.OfferStatus.OPEN));

        vm.warp(block.timestamp + 1);
        assertEq(uint8(market.getOffer(id).status), uint8(SecondaryMarket.OfferStatus.EXPIRED));
        vm.prank(buyerB);
        vm.expectRevert(SecondaryMarket.OfferExpired.selector);
        market.settleOffer(id);
    }

    function test_SelfTradeBlocked() public {
        uint256 id = _offer(sellerA, 20);
        vm.prank(sellerA);
        vm.expectRevert(SecondaryMarket.SelfTrade.selector);
        market.settleOffer(id);
    }

    function test_CreateOffer_Validation() public {
        vm.startPrank(sellerA);
        vm.expectRevert(SecondaryMarket.InsufficientAllowance.selector);
        market.createOffer(20, 75_000, 1 days, 100, true);

        token.approve(address(market), 10_000);
        vm.expectRevert(SecondaryMarket.InsufficientBalance.selector);
        market.createOffer(601, 75_000, 1 days, 100, true);
        vm.expectRevert(SecondaryMarket.InvalidOffer.selector);
        market.createOffer(0, 75_000, 1 days, 100, true);
        vm.expectRevert(SecondaryMarket.InvalidOffer.selector);
        market.createOffer(1, 75_000, 1 days, 1_001, true); // spread > 10%
        vm.stopPrank();
    }

    function test_Quote_BuyerPaysSpread() public {
        uint256 id = _offer(sellerA, 20); // 20 × R$ 750,00, spread 1% pago pelo comprador
        SecondaryMarket.Quote memory q = market.quoteOffer(id);
        assertEq(q.grossCents, 1_500_000); // R$ 15.000,00
        assertEq(q.spreadCents, 15_000); // R$ 150,00
        assertEq(q.penaltyCents, 0);
        assertEq(q.buyerPaysCents, 1_515_000);
        assertEq(q.sellerReceivesCents, 1_500_000);
    }

    function test_Quote_SellerPaysSpread() public {
        vm.startPrank(sellerA);
        token.approve(address(market), 50);
        uint256 id = market.createOffer(50, 80_000, 12 hours, 150, false);
        vm.stopPrank();
        SecondaryMarket.Quote memory q = market.quoteOffer(id);
        assertEq(q.grossCents, 4_000_000);
        assertEq(q.spreadCents, 60_000);
        assertEq(q.buyerPaysCents, 4_000_000);
        assertEq(q.sellerReceivesCents, 3_940_000);
    }

    function test_SellerSpentQuotasAfterOffer_SettlementReverts() public {
        uint256 id = _offer(sellerA, 20);
        vm.prank(sellerA);
        token.transfer(buyerB, 100); // ainda tem 500
        vm.prank(sellerA);
        token.approve(address(market), 0); // retirou a autorização
        vm.prank(nearLimitC);
        vm.expectRevert(); // transferFrom sem allowance
        market.settleOffer(id);
        assertEq(uint8(market.getOffer(id).status), uint8(SecondaryMarket.OfferStatus.OPEN));
    }

    function test_GetOffersListsEveryState() public {
        uint256 a = _offer(sellerA, 10);
        uint256 b = _offer(sellerA, 10);
        _offer(sellerA, 10);
        vm.prank(buyerB);
        market.settleOffer(a);
        vm.prank(sellerA);
        market.cancelOffer(b);

        SecondaryMarket.Offer[] memory list = market.getOffers();
        assertEq(list.length, 3);
        assertEq(uint8(list[0].status), uint8(SecondaryMarket.OfferStatus.SETTLED));
        assertEq(list[0].buyer, buyerB);
        assertEq(uint8(list[1].status), uint8(SecondaryMarket.OfferStatus.CANCELLED));
        assertEq(uint8(list[2].status), uint8(SecondaryMarket.OfferStatus.OPEN));
    }
}
