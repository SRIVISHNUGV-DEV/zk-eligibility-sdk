// SPDX-License-Identifier: MIT

pragma solidity ^0.8.3;

/**
 * @title IZKVerifier1 / IZKVerifier4
 * @notice Interfaces matching the generated Groth16 verifier contracts.
 *         Boolean rules emit one public signal; ACTIVITY_CLASS emits four.
 */
interface IZKVerifier1 {
    function verifyProof(
        uint256[2] calldata a,
        uint256[2][2] calldata b,
        uint256[2] calldata c,
        uint256[1] calldata publicSignals
    ) external view returns (bool);
}

interface IZKVerifier4 {
    function verifyProof(
        uint256[2] calldata a,
        uint256[2][2] calldata b,
        uint256[2] calldata c,
        uint256[4] calldata publicSignals
    ) external view returns (bool);
}
