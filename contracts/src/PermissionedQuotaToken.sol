// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ComplianceModule} from "./ComplianceModule.sol";

/// @title PermissionedQuotaToken
/// @notice Cota fictícia (ERC-20, 0 casas decimais). A regra mora DENTRO do token:
///         `_update` é o caminho único de `transfer`, `transferFrom` e `mint` no OpenZeppelin v5,
///         então nenhuma chamada direta ao contrato consegue pular o ComplianceModule.
contract PermissionedQuotaToken is ERC20, AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    ComplianceModule public immutable compliance;

    /// @dev Erro único com código legível, ex.: TransferNotCompliant("ERR_BUYER_REVOKED")
    error TransferNotCompliant(bytes32 code);

    constructor(address admin, ComplianceModule compliance_) ERC20("Cota Ficticia D9", "COTA") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
        compliance = compliance_;
    }

    function decimals() public pure override returns (uint8) {
        return 0; // cotas inteiras: 1 = uma cota
    }

    function mint(address to, uint256 amount) external onlyRole(ISSUER_ROLE) {
        (bool ok, bytes32 code) = compliance.checkMint(to, amount);
        if (!ok) revert TransferNotCompliant(code);
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        // Transferência entre carteiras (não é emissão nem queima): aplica as 5 verificações.
        if (from != address(0) && to != address(0)) {
            (bool ok, bytes32 code) = compliance.checkTransfer(from, to, value);
            if (!ok) revert TransferNotCompliant(code);
        }
        super._update(from, to, value);
    }
}
