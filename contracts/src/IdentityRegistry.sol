// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title IdentityRegistry
/// @notice Cadastro on-chain de QUEM pode negociar (inspirado no ERC-3643).
///         Guarda apenas estados técnicos: endereço, status, jurisdição fictícia e fim da carência.
///         Nenhum nome, documento ou dado pessoal é gravado aqui.
contract IdentityRegistry is AccessControl {
    bytes32 public constant REGISTRAR_ROLE = keccak256("REGISTRAR_ROLE");

    /// UNREGISTERED = nunca cadastrada · PENDING = cadastrada, ainda não aprovada
    /// APPROVED = pode negociar · REVOKED = perdeu a aprovação
    enum Status {
        UNREGISTERED,
        PENDING,
        APPROVED,
        REVOKED
    }

    struct Wallet {
        Status status;
        uint16 jurisdiction; // ex.: 1 = J1, 2 = J2 (permitidas), 9 = J9 (restrita)
        uint64 unlockTimestamp; // carência: o remetente só transfere a partir deste instante
    }

    mapping(address => Wallet) private _wallets;
    mapping(uint16 => bool) public allowedJurisdiction;
    address[] private _registered; // lista pública de endereços cadastrados (para a interface)

    event WalletSet(address indexed wallet, Status status, uint16 jurisdiction, uint64 unlockTimestamp);
    event JurisdictionSet(uint16 indexed code, bool allowed);

    error ZeroAddress();
    error WalletNotRegistered(address wallet);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(REGISTRAR_ROLE, admin);
        _setJurisdiction(1, true);
        _setJurisdiction(2, true);
        _setJurisdiction(9, false);
    }

    // ---------- escrita (somente REGISTRAR_ROLE) ----------

    function setWallet(address wallet, Status status, uint16 jurisdiction, uint64 unlockTimestamp)
        external
        onlyRole(REGISTRAR_ROLE)
    {
        if (wallet == address(0)) revert ZeroAddress();
        if (_wallets[wallet].status == Status.UNREGISTERED && status != Status.UNREGISTERED) {
            _registered.push(wallet);
        }
        _wallets[wallet] = Wallet(status, jurisdiction, unlockTimestamp);
        emit WalletSet(wallet, status, jurisdiction, unlockTimestamp);
    }

    /// @notice Revoga em 1 clique (mantém jurisdição e carência).
    function revokeWallet(address wallet) external onlyRole(REGISTRAR_ROLE) {
        _setStatus(wallet, Status.REVOKED);
    }

    /// @notice Reaprova em 1 clique (mantém jurisdição e carência).
    function approveWallet(address wallet) external onlyRole(REGISTRAR_ROLE) {
        _setStatus(wallet, Status.APPROVED);
    }

    function setAllowedJurisdiction(uint16 code, bool allowed) external onlyRole(REGISTRAR_ROLE) {
        _setJurisdiction(code, allowed);
    }

    // ---------- leitura ----------

    function getWallet(address wallet) external view returns (Wallet memory) {
        return _wallets[wallet];
    }

    function registeredWallets() external view returns (address[] memory) {
        return _registered;
    }

    // ---------- internos ----------

    function _setStatus(address wallet, Status status) private {
        Wallet storage w = _wallets[wallet];
        if (w.status == Status.UNREGISTERED) revert WalletNotRegistered(wallet);
        w.status = status;
        emit WalletSet(wallet, status, w.jurisdiction, w.unlockTimestamp);
    }

    function _setJurisdiction(uint16 code, bool allowed) private {
        allowedJurisdiction[code] = allowed;
        emit JurisdictionSet(code, allowed);
    }
}
