// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IdentityRegistry} from "./IdentityRegistry.sol";
import {AttestationRegistry} from "./AttestationRegistry.sol";

/// @title ComplianceModule
/// @notice O "juiz" das transferências. Avalia sempre na mesma ordem:
///
///   0. Lastro       — atestação válida e cobrindo o supply
///   1. Remetente    — aprovado e em jurisdição permitida
///   2. Comprador    — aprovado e em jurisdição permitida
///   3. Carência     — block.timestamp >= unlockTimestamp do remetente
///   4. Concentração — saldo final do comprador <= 20% do supply
///
/// A primeira regra que falha define o código devolvido (prioridade determinística).
contract ComplianceModule is AccessControl {
    bytes32 public constant COMPLIANCE_ADMIN = keccak256("COMPLIANCE_ADMIN");

    // Códigos legíveis (bytes32 de texto) — a interface traduz cada um para uma frase amigável.
    bytes32 public constant OK = "OK";
    bytes32 public constant ERR_ATTESTATION_EXPIRED = "ERR_ATTESTATION_EXPIRED";
    bytes32 public constant ERR_SENDER_NOT_ELIGIBLE = "ERR_SENDER_NOT_ELIGIBLE";
    bytes32 public constant ERR_SENDER_JURISDICTION = "ERR_SENDER_JURISDICTION";
    bytes32 public constant ERR_BUYER_REVOKED = "ERR_BUYER_REVOKED";
    bytes32 public constant ERR_BUYER_NOT_APPROVED = "ERR_BUYER_NOT_APPROVED";
    bytes32 public constant ERR_BUYER_JURISDICTION = "ERR_BUYER_JURISDICTION";
    bytes32 public constant ERR_LOCKUP_ACTIVE = "ERR_LOCKUP_ACTIVE";
    bytes32 public constant ERR_CONCENTRATION_LIMIT = "ERR_CONCENTRATION_LIMIT";

    uint16 public constant BPS = 10_000;

    IdentityRegistry public immutable identity;
    AttestationRegistry public immutable attestation;
    IERC20 public token; // definido uma única vez, depois do deploy do token

    uint16 public maxConcentrationBps = 2_000; // 20,00%

    event TokenBound(address token);
    event MaxConcentrationSet(uint16 bps);

    error TokenAlreadyBound();
    error InvalidBps();

    constructor(address admin, IdentityRegistry identity_, AttestationRegistry attestation_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(COMPLIANCE_ADMIN, admin);
        identity = identity_;
        attestation = attestation_;
    }

    function bindToken(IERC20 token_) external onlyRole(COMPLIANCE_ADMIN) {
        if (address(token) != address(0)) revert TokenAlreadyBound();
        token = token_;
        emit TokenBound(address(token_));
    }

    function setMaxConcentrationBps(uint16 bps) external onlyRole(COMPLIANCE_ADMIN) {
        if (bps == 0 || bps > BPS) revert InvalidBps();
        maxConcentrationBps = bps;
        emit MaxConcentrationSet(bps);
    }

    // ---------------- avaliação ----------------

    /// @notice Resultado de cada regra, na ordem 0→4 (OK ou o código de erro). Usado pela tela de Compliance.
    function evaluateAll(address from, address to, uint256 amount) public view returns (bytes32[5] memory codes) {
        IdentityRegistry.Wallet memory s = identity.getWallet(from);
        IdentityRegistry.Wallet memory r = identity.getWallet(to);

        codes[0] = attestation.isAttestationValid(token.totalSupply()) ? OK : ERR_ATTESTATION_EXPIRED;
        codes[1] = _senderCode(s);
        codes[2] = _buyerCode(r);
        codes[3] = block.timestamp >= s.unlockTimestamp ? OK : ERR_LOCKUP_ACTIVE;
        codes[4] = _withinConcentration(token.balanceOf(to) + amount, token.totalSupply())
            ? OK
            : ERR_CONCENTRATION_LIMIT;
    }

    /// @notice Primeira regra que falha (ou OK). Chamado pelo token em TODA transferência.
    function checkTransfer(address from, address to, uint256 amount) external view returns (bool ok, bytes32 code) {
        bytes32[5] memory codes = evaluateAll(from, to, amount);
        for (uint256 i = 0; i < 5; i++) {
            if (codes[i] != OK) return (false, codes[i]);
        }
        return (true, OK);
    }

    /// @notice Emissão: exige lastro para o novo supply e destinatário elegível.
    function checkMint(address to, uint256 amount) external view returns (bool ok, bytes32 code) {
        if (!attestation.isAttestationValid(token.totalSupply() + amount)) return (false, ERR_ATTESTATION_EXPIRED);
        bytes32 buyer = _buyerCode(identity.getWallet(to));
        if (buyer != OK) return (false, buyer);
        return (true, OK);
    }

    // ---------------- internos ----------------

    function _senderCode(IdentityRegistry.Wallet memory s) private view returns (bytes32) {
        if (s.status != IdentityRegistry.Status.APPROVED) return ERR_SENDER_NOT_ELIGIBLE;
        if (!identity.allowedJurisdiction(s.jurisdiction)) return ERR_SENDER_JURISDICTION;
        return OK;
    }

    function _buyerCode(IdentityRegistry.Wallet memory r) private view returns (bytes32) {
        if (r.status == IdentityRegistry.Status.REVOKED) return ERR_BUYER_REVOKED;
        if (r.status != IdentityRegistry.Status.APPROVED) return ERR_BUYER_NOT_APPROVED;
        if (!identity.allowedJurisdiction(r.jurisdiction)) return ERR_BUYER_JURISDICTION;
        return OK;
    }

    /// (saldo final) * 10000 <= supply * 2000  →  com supply 1000: 200 passa, 201 reverte
    function _withinConcentration(uint256 resultingBalance, uint256 supply) private view returns (bool) {
        return resultingBalance * BPS <= supply * maxConcentrationBps;
    }
}
