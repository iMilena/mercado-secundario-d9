// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {BaseSetup} from "../BaseSetup.sol";
import {IdentityRegistry} from "../../src/IdentityRegistry.sol";
import {PermissionedQuotaToken} from "../../src/PermissionedQuotaToken.sol";
import {SecondaryMarket} from "../../src/SecondaryMarket.sol";

/// @dev O fuzzer chama estas ações em sequências aleatórias.
///      "ghost variables" guardam o que aconteceu para as invariantes conferirem.
contract MarketHandler is Test {
    IdentityRegistry identity;
    PermissionedQuotaToken token;
    SecondaryMarket market;
    address admin;
    address[] public actors;

    mapping(uint256 => uint256) public settlements; // offerId → nº de liquidações bem-sucedidas
    uint256 public ineligibleDeliveries; // transferências que entregaram cotas a quem não podia receber
    uint256 public totalSettled;

    constructor(IdentityRegistry i, PermissionedQuotaToken t, SecondaryMarket m, address a, address[] memory act) {
        identity = i;
        token = t;
        market = m;
        admin = a;
        actors = act;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % actors.length];
    }

    function _eligibleBuyer(address who) internal view returns (bool) {
        IdentityRegistry.Wallet memory w = identity.getWallet(who);
        return w.status == IdentityRegistry.Status.APPROVED && identity.allowedJurisdiction(w.jurisdiction);
    }

    function createOffer(uint256 seed, uint256 amount, uint256 duration, uint16 spread) external {
        address seller = _actor(seed);
        uint256 bal = token.balanceOf(seller);
        if (bal == 0) return;
        amount = bound(amount, 1, bal);
        vm.startPrank(seller);
        token.approve(address(market), amount);
        try market.createOffer(amount, 75_000, uint64(bound(duration, 1, 3 days)), uint16(bound(spread, 0, 1_000)), seed % 2 == 0) {} catch {}
        vm.stopPrank();
    }

    function settle(uint256 seed, uint256 offerSeed) external {
        uint256 n = market.offerCount();
        if (n == 0) return;
        uint256 id = bound(offerSeed, 1, n);
        address buyer = _actor(seed);
        bool eligible = _eligibleBuyer(buyer);
        vm.prank(buyer);
        try market.settleOffer(id) {
            settlements[id] += 1;
            totalSettled += 1;
            if (!eligible) ineligibleDeliveries += 1;
        } catch {}
    }

    function cancel(uint256 offerSeed) external {
        uint256 n = market.offerCount();
        if (n == 0) return;
        uint256 id = bound(offerSeed, 1, n);
        vm.prank(market.getOffer(id).seller);
        try market.cancelOffer(id) {} catch {}
    }

    function directTransfer(uint256 fromSeed, uint256 toSeed, uint256 amount) external {
        address from = _actor(fromSeed);
        address to = _actor(toSeed);
        bool eligible = _eligibleBuyer(to);
        amount = bound(amount, 0, token.balanceOf(from));
        vm.prank(from);
        try token.transfer(to, amount) {
            if (!eligible && amount > 0 && from != to) ineligibleDeliveries += 1;
        } catch {}
    }

    function setStatus(uint256 seed, uint8 status, uint16 jurisdictionSeed) external {
        uint16 j = [uint16(1), 2, 9][jurisdictionSeed % 3];
        vm.prank(admin);
        identity.setWallet(_actor(seed), IdentityRegistry.Status(bound(status, 1, 3)), j, 0);
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 12 hours));
    }
}

contract MarketInvariantTest is StdInvariant, BaseSetup {
    MarketHandler handler;

    function setUp() public override {
        super.setUp();
        // Mantém o lastro válido durante o fuzzing (a regra 0 já tem testes próprios)
        vm.prank(admin);
        attestation.publishAttestation("Custodiante Ficticio", 1_000, uint64(block.timestamp + 3650 days), bytes32(0));

        address[] memory actors = new address[](6);
        actors[0] = sellerA;
        actors[1] = buyerB;
        actors[2] = nearLimitC;
        actors[3] = lockedD;
        actors[4] = restrictedE;
        actors[5] = pendingF;
        handler = new MarketHandler(identity, token, market, admin, actors);
        targetContract(address(handler));
    }

    /// (a) Conservação: a soma de todos os saldos é sempre o supply — nunca surgem cotas extras.
    function invariant_A_BalancesSumToSupply() public view {
        uint256 sum;
        for (uint256 i = 0; i < handler.actorCount(); i++) sum += token.balanceOf(handler.actors(i));
        assertEq(sum, token.totalSupply());
        assertEq(token.totalSupply(), 1_000);
    }

    /// (b) Toda oferta é liquidada no máximo uma vez.
    function invariant_B_OfferSettledAtMostOnce() public view {
        uint256 n = market.offerCount();
        for (uint256 id = 1; id <= n; id++) assertLe(handler.settlements(id), 1);
    }

    /// (c) Nenhuma transferência válida entregou cotas a um destinatário inelegível.
    function invariant_C_NoDeliveryToIneligible() public view {
        assertEq(handler.ineligibleDeliveries(), 0);
    }
}
