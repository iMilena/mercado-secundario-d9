// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PermissionedQuotaToken} from "./PermissionedQuotaToken.sol";
import {ComplianceModule} from "./ComplianceModule.sol";

/// @title SecondaryMarket
/// @notice Balcão de ofertas de cotas: criar → (cancelar | expirar | liquidar uma única vez).
///
/// Como funciona o dinheiro: o PREÇO é fictício (centavos de R$) e serve para a memória de cálculo.
/// Só as COTAS andam on-chain. O pagamento em reais fica fora do escopo da demonstração.
///
/// Custos:
///   spread  = bruto × spreadBps / 10000, pago pelo comprador OU descontado do vendedor (definido na oferta)
///   penalidade = 0 (cancelar antes do aceite é gratuito; não há outra penalidade nesta versão)
contract SecondaryMarket is ReentrancyGuard {
    enum OfferStatus {
        OPEN,
        SETTLED,
        CANCELLED,
        EXPIRED // nunca gravado: calculado na leitura quando o prazo passou
    }

    struct Offer {
        uint256 id;
        address seller;
        address buyer; // preenchido na liquidação
        uint256 amount; // cotas
        uint256 unitPriceCents; // preço fictício por cota, em centavos
        uint16 spreadBps; // 100 = 1,00%
        bool buyerPaysSpread;
        uint64 createdAt;
        uint64 expiresAt;
        OfferStatus status;
    }

    struct Quote {
        uint256 grossCents; // quantidade × preço
        uint256 spreadCents;
        uint256 penaltyCents;
        uint256 buyerPaysCents;
        uint256 sellerReceivesCents;
    }

    uint16 public constant MAX_SPREAD_BPS = 1_000; // 10%
    uint64 public constant MAX_DURATION = 30 days;

    PermissionedQuotaToken public immutable token;
    ComplianceModule public immutable compliance;

    Offer[] private _offers; // offerId = índice + 1

    event OfferCreated(uint256 indexed offerId, address indexed seller, uint256 amount, uint256 unitPriceCents, uint64 expiresAt);
    event OfferCancelled(uint256 indexed offerId);
    event OfferSettled(uint256 indexed offerId, address indexed seller, address indexed buyer, uint256 amount, uint256 buyerPaysCents);

    error InvalidOffer();
    error InsufficientBalance();
    error InsufficientAllowance();
    error OfferNotFound();
    error OfferNotOpen();
    error OfferExpired();
    error NotSeller();
    error SelfTrade();

    constructor(PermissionedQuotaToken token_) {
        token = token_;
        compliance = token_.compliance();
    }

    // ---------------- vendedor ----------------

    /// @dev Antes, o vendedor chama token.approve(market, amount). As cotas ficam na carteira dele até a liquidação.
    function createOffer(uint256 amount, uint256 unitPriceCents, uint64 durationSec, uint16 spreadBps, bool buyerPaysSpread)
        external
        returns (uint256 offerId)
    {
        if (amount == 0 || unitPriceCents == 0 || durationSec == 0 || durationSec > MAX_DURATION || spreadBps > MAX_SPREAD_BPS) {
            revert InvalidOffer();
        }
        if (token.balanceOf(msg.sender) < amount) revert InsufficientBalance();
        if (token.allowance(msg.sender, address(this)) < amount) revert InsufficientAllowance();

        offerId = _offers.length + 1;
        uint64 expiresAt = uint64(block.timestamp) + durationSec;
        _offers.push(
            Offer(offerId, msg.sender, address(0), amount, unitPriceCents, spreadBps, buyerPaysSpread, uint64(block.timestamp), expiresAt, OfferStatus.OPEN)
        );
        emit OfferCreated(offerId, msg.sender, amount, unitPriceCents, expiresAt);
    }

    function cancelOffer(uint256 offerId) external {
        Offer storage o = _get(offerId);
        if (o.seller != msg.sender) revert NotSeller();
        if (o.status != OfferStatus.OPEN) revert OfferNotOpen();
        o.status = OfferStatus.CANCELLED;
        emit OfferCancelled(offerId);
    }

    // ---------------- comprador ----------------

    /// @notice Aceite + liquidação atômica. Revalida TUDO no bloco da execução.
    function settleOffer(uint256 offerId) external nonReentrant {
        Offer storage o = _get(offerId);

        // Checks
        if (o.status != OfferStatus.OPEN) revert OfferNotOpen();
        if (block.timestamp > o.expiresAt) revert OfferExpired();
        if (msg.sender == o.seller) revert SelfTrade();
        (bool ok, bytes32 code) = compliance.checkTransfer(o.seller, msg.sender, o.amount);
        if (!ok) revert PermissionedQuotaToken.TransferNotCompliant(code);

        // Effects (antes da chamada externa → impossível liquidar duas vezes)
        o.status = OfferStatus.SETTLED;
        o.buyer = msg.sender;

        // Interaction (o token ainda roda o compliance de novo dentro de _update)
        token.transferFrom(o.seller, msg.sender, o.amount);

        emit OfferSettled(offerId, o.seller, msg.sender, o.amount, quoteOffer(offerId).buyerPaysCents);
    }

    // ---------------- leitura ----------------

    /// @notice Memória de cálculo da oferta.
    function quoteOffer(uint256 offerId) public view returns (Quote memory q) {
        Offer storage o = _get(offerId);
        q.grossCents = o.amount * o.unitPriceCents;
        q.spreadCents = (q.grossCents * o.spreadBps) / 10_000;
        q.penaltyCents = 0;
        if (o.buyerPaysSpread) {
            q.buyerPaysCents = q.grossCents + q.spreadCents;
            q.sellerReceivesCents = q.grossCents;
        } else {
            q.buyerPaysCents = q.grossCents;
            q.sellerReceivesCents = q.grossCents - q.spreadCents;
        }
    }

    function getOffer(uint256 offerId) public view returns (Offer memory o) {
        o = _get(offerId);
        if (o.status == OfferStatus.OPEN && block.timestamp > o.expiresAt) o.status = OfferStatus.EXPIRED;
    }

    /// @notice Todas as ofertas (abertas, liquidadas, canceladas e expiradas), com status efetivo.
    function getOffers() external view returns (Offer[] memory list) {
        list = new Offer[](_offers.length);
        for (uint256 i = 0; i < _offers.length; i++) {
            list[i] = getOffer(i + 1);
        }
    }

    function offerCount() external view returns (uint256) {
        return _offers.length;
    }

    function _get(uint256 offerId) private view returns (Offer storage) {
        if (offerId == 0 || offerId > _offers.length) revert OfferNotFound();
        return _offers[offerId - 1];
    }
}
