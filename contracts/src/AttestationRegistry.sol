// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title AttestationRegistry
/// @notice Atestação FICTÍCIA de lastro: um emissor (ATTESTER_ROLE) declara quantas cotas
///         estão lastreadas e até quando essa declaração vale.
///         Fonte de confiança: o endereço que detém ATTESTER_ROLE. O contrato não verifica o
///         ativo do mundo real; ele só impede operações quando a declaração vence ou é insuficiente.
contract AttestationRegistry is AccessControl {
    bytes32 public constant ATTESTER_ROLE = keccak256("ATTESTER_ROLE");

    struct Attestation {
        string issuerLabel; // ex.: "Custodiante Fictício S.A."
        uint256 attestedVolume; // cotas lastreadas
        uint64 issuedAt;
        uint64 validUntil;
        bytes32 proofHash; // hash do relatório fictício (o documento fica fora da cadeia)
    }

    Attestation private _current;

    event AttestationPublished(string issuerLabel, uint256 attestedVolume, uint64 validUntil, bytes32 proofHash);
    event AttestationExpiredManually(uint64 at);

    error ValidUntilInPast();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ATTESTER_ROLE, admin);
    }

    function publishAttestation(
        string calldata issuerLabel,
        uint256 attestedVolume,
        uint64 validUntil,
        bytes32 proofHash
    ) external onlyRole(ATTESTER_ROLE) {
        if (validUntil <= block.timestamp) revert ValidUntilInPast();
        _current = Attestation(issuerLabel, attestedVolume, uint64(block.timestamp), validUntil, proofHash);
        emit AttestationPublished(issuerLabel, attestedVolume, validUntil, proofHash);
    }

    /// @notice Botão de demonstração: faz a atestação vencer agora para mostrar o bloqueio da Regra 0.
    function expireNow() external onlyRole(ATTESTER_ROLE) {
        _current.validUntil = uint64(block.timestamp) - 1;
        emit AttestationExpiredManually(uint64(block.timestamp));
    }

    function current() external view returns (Attestation memory) {
        return _current;
    }

    /// @notice Válida se ainda não venceu E cobre o volume em circulação.
    function isAttestationValid(uint256 supply) public view returns (bool) {
        return block.timestamp <= _current.validUntil && supply <= _current.attestedVolume;
    }
}
