// SPDX-License-Identifier: MIT
pragma solidity ^0.8.3;

/**
 * @title IZKVerifier
 * @notice Standard interface implemented by all Groth16 verifier contracts
 */
/// @dev Generated Groth16 verifiers expose fixed-size public-signal
///      arrays (uint256[1] for boolean rules, uint256[4] for
///      ACTIVITY_CLASS). A dynamic uint256[] interface has a different
///      selector and cannot call them, so dispatch by length.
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

/**
 * @title EligibilityGate
 * @notice Routes ZK proofs to rule-specific verifiers
 * @dev This contract contains NO business logic.
 *      It is a pure verification router.
 */
contract EligibilityGate {
    /// -----------------------------------------------------------------------
    /// Errors
    /// -----------------------------------------------------------------------

    error VerifierNotSet(bytes32 ruleId);
    error ZeroAddress();
    error ProofExpired();
    error ExpiryTooFar();
    error NonceAlreadyUsed();
    error ProofAlreadyUsed();
    error InvalidPublicSignals();

    /// -----------------------------------------------------------------------
    /// Events
    /// -----------------------------------------------------------------------

    event VerifierSet(bytes32 indexed ruleId, address verifier);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProofVerified(
        bytes32 indexed ruleId,
        address indexed verifier,
        address indexed sender,
        uint256 nonce,
        bool isValid,
        uint256 blockNumber
    );

    /// -----------------------------------------------------------------------
    /// Storage
    /// -----------------------------------------------------------------------

    address public owner;

    // ruleId => verifier contract
    mapping(bytes32 => address) public verifiers;

    // ruleId => sender => last used nonce
    mapping(bytes32 => mapping(address => uint256)) public usedNonces;
    mapping(bytes32 => bool) public usedProofDigests;

    uint256 public constant MAX_PROOF_LIFETIME = 100; // blocks

    /// -----------------------------------------------------------------------
    /// Structs
    /// -----------------------------------------------------------------------

    struct Proof {
        uint256[2] a;
        uint256[2][2] b;
        uint256[2] c;
    }

    /// -----------------------------------------------------------------------
    /// Modifiers
    /// -----------------------------------------------------------------------

    modifier onlyOwner() {
        require(msg.sender == owner, "NOT_OWNER");
        _;
    }

    /// -----------------------------------------------------------------------
    /// Constructor
    /// -----------------------------------------------------------------------

    constructor(address _owner) {
        if (_owner == address(0)) revert ZeroAddress();
        owner = _owner;
    }

    /// -----------------------------------------------------------------------
    /// Admin
    /// -----------------------------------------------------------------------

    /**
     * @notice Set or update verifier contract for a rule
     * @param ruleId keccak256 hash of rule name
     * @param verifier Address of Groth16 verifier
     */
    function setVerifier(bytes32 ruleId, address verifier) external onlyOwner {
        if (verifier == address(0) || verifier.code.length == 0) revert ZeroAddress();

        verifiers[ruleId] = verifier;
        emit VerifierSet(ruleId, verifier);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /**
     * @notice A proof can verify for a FALSE statement (circuit output
     *         isValid = 0 is itself a public signal). Require the public
     *         signals to assert eligibility: boolean rules emit [1];
     *         ACTIVITY_CLASS emits a one-hot vector of length 4.
     */
    function _signalsAssertEligibility(uint256[] calldata publicSignals) internal pure returns (bool) {
        if (publicSignals.length == 1) {
            return publicSignals[0] == 1;
        }
        if (publicSignals.length == 4) {
            uint256 ones = 0;
            for (uint256 i = 0; i < 4; i++) {
                if (publicSignals[i] > 1) return false;
                ones += publicSignals[i];
            }
            return ones == 1;
        }
        return false;
    }

    /// -----------------------------------------------------------------------
    /// Verification
    /// -----------------------------------------------------------------------

    /**
     * @notice Verify an eligibility proof
     * @param ruleId keccak256 hash identifying the rule
     * @param proof Groth16 proof (a, b, c)
     * @param publicSignals Public signals emitted by the circuit
     * @return isValid True if proof is valid
     */
    function verifyEligibility(
        bytes32 ruleId,
        Proof calldata proof,
        uint256[] calldata publicSignals,
        uint256 nonce,
        uint256 expiryBlock
    ) external returns (bool isValid) {
        // Check expiry
        if (block.number > expiryBlock) revert ProofExpired();
        if (expiryBlock > block.number + MAX_PROOF_LIFETIME) revert ExpiryTooFar();

        if (!_signalsAssertEligibility(publicSignals)) revert InvalidPublicSignals();

        address verifier = verifiers[ruleId];
        if (verifier == address(0)) revert VerifierNotSet(ruleId);

        bool ok;
        if (publicSignals.length == 1) {
            ok = IZKVerifier1(verifier).verifyProof(
                proof.a,
                proof.b,
                proof.c,
                [publicSignals[0]]
            );
        } else {
            // _signalsAssertEligibility has already enforced length 4.
            ok = IZKVerifier4(verifier).verifyProof(
                proof.a,
                proof.b,
                proof.c,
                [publicSignals[0], publicSignals[1], publicSignals[2], publicSignals[3]]
            );
        }

        // Replay protections are enforced for valid proofs only.
        if (ok) {
            bytes32 digest = keccak256(
                abi.encode(ruleId, proof.a, proof.b, proof.c, publicSignals)
            );
            if (usedProofDigests[digest]) revert ProofAlreadyUsed();
            if (usedNonces[ruleId][msg.sender] >= nonce) revert NonceAlreadyUsed();

            usedProofDigests[digest] = true;
            usedNonces[ruleId][msg.sender] = nonce;
        }

        emit ProofVerified(ruleId, verifier, msg.sender, nonce, ok, block.number);

        return ok;
    }
}
