// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice The part of the ENSv2 `PermissionedRegistry` (live UserRegistry 0xC927…e08d) the registrar
///         calls. `registry` is `IRegistry` in the original; it is an address in the ABI.
interface IUniverseSubregistry {
    function register(
        string calldata label,
        address owner,
        address registry,
        address resolver,
        uint256 roleBitmap,
        uint64 expiry
    ) external returns (uint256 tokenId);

    function renew(uint256 anyId, uint64 newExpiry) external;

    function getExpiry(uint256 anyId) external view returns (uint64);

    function getTokenId(uint256 anyId) external view returns (uint256);

    function latestOwnerOf(uint256 tokenId) external view returns (address);
}

/// @notice ERC-8004 Identity Registry: agents are ERC-721 tokens.
interface IIdentityRegistry {
    function ownerOf(uint256 agentId) external view returns (address);
}

/**
 * @title UniverseRegistrar
 * @notice Rents `<label>.universe.eth` on the `universe.eth` ENSv2 subregistry to the owner of the
 *         matching ERC-8004 agent (EID-807, decision 0044).
 *         - Eligibility: an EIP-712 `Claim` signed by the universe.eth gateway signer binds label, agent and claimer.
 *           When the agent lives on this chain the registrar also checks `ownerOf(agentId)` on chain.
 *         - Rent: `pricePerYear * duration / 365 days` in USDC, sent straight from the payer to
 *           `beneficiary`; this contract never holds funds. Term 28 days to 1 year.
 *         - The holder owns the name until it expires and may transfer it; only this registrar can
 *           extend it, so every name comes back when its term ends.
 *         - Grace: for 28 days after expiry only the last holder may claim or renew. Expiry and holder
 *           are read from the registry, never stored here.
 *         The registrar needs `ROLE_REGISTRAR` and `ROLE_RENEW` on the subregistry root.
 */
contract UniverseRegistrar is Ownable, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    struct Attestation {
        uint256 agentId;
        uint256 agentChainId;
        address claimer;
        uint256 nonce;
        uint64 deadline;
        bytes signature;
    }

    bytes32 public constant CLAIM_TYPEHASH = keccak256(
        "Claim(string label,uint256 agentId,uint256 agentChainId,address claimer,uint256 nonce,uint64 deadline)"
    );

    uint64 public constant GRACE_PERIOD = 28 days;
    uint64 public constant MIN_DURATION = 28 days;
    uint64 public constant MAX_DURATION = 365 days;

    /// @dev RegistryRolesLib: set-subregistry and set-resolver plus their admin roles, so the holder can
    ///      delegate them, and the right to transfer the name. Never renew or unregister: only this
    ///      registrar extends a name. Admin roles on a name can only be given at registration.
    uint256 internal constant ROLE_SET_SUBREGISTRY = 1 << 20;
    uint256 internal constant ROLE_SET_RESOLVER = 1 << 24;
    uint256 internal constant ROLE_CAN_TRANSFER_ADMIN = (1 << 28) << 128;
    uint256 public constant HOLDER_ROLES = ROLE_SET_SUBREGISTRY | (ROLE_SET_SUBREGISTRY << 128)
        | ROLE_SET_RESOLVER | (ROLE_SET_RESOLVER << 128) | ROLE_CAN_TRANSFER_ADMIN;

    IERC20 public immutable paymentToken;
    IUniverseSubregistry public immutable registry;

    uint256 public pricePerYear;
    address public beneficiary;
    address public defaultResolver;
    IIdentityRegistry public identityRegistry;
    mapping(address => bool) public signers;
    mapping(uint256 => bool) public usedNonces;

    event Claimed(
        bytes32 indexed labelhash,
        string label,
        address indexed owner,
        uint256 indexed agentId,
        uint256 agentChainId,
        uint64 expires,
        uint256 paid
    );
    event Renewed(
        bytes32 indexed labelhash,
        string label,
        address indexed owner,
        uint256 indexed agentId,
        uint256 agentChainId,
        uint64 expires,
        uint256 paid
    );
    event PricePerYearChanged(uint256 pricePerYear);
    event BeneficiaryChanged(address indexed beneficiary);
    event SignerChanged(address indexed signer, bool trusted);
    event DefaultResolverChanged(address indexed resolver);
    event IdentityRegistryChanged(address indexed identityRegistry);

    error ZeroAddress();
    error InvalidLabel(string label);
    error InvalidDuration(uint64 duration);
    error AttestationExpired(uint64 deadline);
    error WrongClaimer(address claimer);
    error NonceUsed(uint256 nonce);
    error UnknownSigner(address signer);
    error NotAgentOwner(uint256 agentId, address owner);
    error NameNotAvailable(string label);
    error InGracePeriod(string label, address lastHolder);
    error NotRenewable(string label);
    error NotHolder(string label, address lastHolder);
    error ExpiryTooFar(uint64 expires, uint256 max);

    constructor(
        address owner_,
        address beneficiary_,
        IERC20 paymentToken_,
        IUniverseSubregistry registry_,
        IIdentityRegistry identityRegistry_,
        address defaultResolver_,
        uint256 pricePerYear_,
        address[] memory signers_
    ) Ownable(owner_) EIP712("UniverseRegistrar", "1") {
        if (
            address(paymentToken_) == address(0) || address(registry_) == address(0)
                || beneficiary_ == address(0) || address(identityRegistry_) == address(0)
        ) revert ZeroAddress();
        paymentToken = paymentToken_;
        registry = registry_;
        beneficiary = beneficiary_;
        identityRegistry = identityRegistry_;
        defaultResolver = defaultResolver_;
        pricePerYear = pricePerYear_;
        emit BeneficiaryChanged(beneficiary_);
        emit IdentityRegistryChanged(address(identityRegistry_));
        emit DefaultResolverChanged(defaultResolver_);
        emit PricePerYearChanged(pricePerYear_);
        for (uint256 i = 0; i < signers_.length; i++) {
            signers[signers_[i]] = true;
            emit SignerChanged(signers_[i], true);
        }
    }

    // ---------------------------------------------------------------- claim and renew

    /// @notice Rent an unregistered or lapsed `<label>.universe.eth` for `duration` seconds. The caller
    ///         must own the agent named in the attestation and approve `price(duration)` USDC first.
    function claim(string calldata label, uint64 duration, Attestation calldata att)
        external
        whenNotPaused
        nonReentrant
        returns (uint64 expires)
    {
        _checkLabel(label);
        _checkDuration(duration);
        _checkEligibility(label, att);

        bytes32 labelhash = keccak256(bytes(label));
        uint64 expiry = registry.getExpiry(uint256(labelhash));
        if (block.timestamp < expiry) revert NameNotAvailable(label);
        address holder = lastHolder(labelhash);
        if (expiry != 0 && block.timestamp < uint256(expiry) + GRACE_PERIOD && holder != msg.sender)
        {
            revert InGracePeriod(label, holder);
        }

        expires = uint64(block.timestamp) + duration;
        uint256 paid = _collect(duration);
        registry.register(label, msg.sender, address(0), defaultResolver, HOLDER_ROLES, expires);
        emit Claimed(labelhash, label, msg.sender, att.agentId, att.agentChainId, expires, paid);
    }

    /// @notice Extend a live name, or one within grace, by `duration` seconds. Only the holder may renew,
    ///         and only while they still own the agent; the new expiry is at most 1 year ahead.
    function renew(string calldata label, uint64 duration, Attestation calldata att)
        external
        whenNotPaused
        nonReentrant
        returns (uint64 expires)
    {
        _checkDuration(duration);
        _checkEligibility(label, att);

        bytes32 labelhash = keccak256(bytes(label));
        uint64 expiry = registry.getExpiry(uint256(labelhash));
        if (expiry == 0 || block.timestamp >= uint256(expiry) + GRACE_PERIOD) {
            revert NotRenewable(label);
        }
        address holder = lastHolder(labelhash);
        if (holder != msg.sender) revert NotHolder(label, holder);

        expires = expiry + duration;
        uint256 max = block.timestamp + MAX_DURATION;
        if (expires > max) revert ExpiryTooFar(expires, max);
        uint256 paid = _collect(duration);
        registry.renew(uint256(labelhash), expires);
        emit Renewed(labelhash, label, msg.sender, att.agentId, att.agentChainId, expires, paid);
    }

    /// @notice The name's current holder, or its last one once expired (follows transfers).
    function lastHolder(bytes32 labelhash) public view returns (address) {
        return registry.latestOwnerOf(registry.getTokenId(uint256(labelhash)));
    }

    /// @notice Rent for `duration` seconds, in payment token units (USDC: 6 decimals).
    function price(uint64 duration) public view returns (uint256) {
        return pricePerYear * duration / 365 days;
    }

    /// @notice EIP-712 digest the gateway signer signs for `label` and `att`.
    function claimDigest(string calldata label, Attestation calldata att)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    CLAIM_TYPEHASH,
                    keccak256(bytes(label)),
                    att.agentId,
                    att.agentChainId,
                    att.claimer,
                    att.nonce,
                    att.deadline
                )
            )
        );
    }

    /// @notice Whether `label` passes the on-chain label rule: `[a-z0-9-]`, 5 to 63 bytes, no hyphen at
    ///         either end (decision 0004). ENSIP-15 normalisation happens in the client.
    function validLabel(string calldata label) public pure returns (bool) {
        bytes calldata b = bytes(label);
        if (b.length < 5 || b.length > 63 || b[0] == "-" || b[b.length - 1] == "-") return false;
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            if (!((c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "-")) return false;
        }
        return true;
    }

    // ---------------------------------------------------------------- admin

    function setPricePerYear(uint256 pricePerYear_) external onlyOwner {
        pricePerYear = pricePerYear_;
        emit PricePerYearChanged(pricePerYear_);
    }

    function setBeneficiary(address beneficiary_) external onlyOwner {
        if (beneficiary_ == address(0)) revert ZeroAddress();
        beneficiary = beneficiary_;
        emit BeneficiaryChanged(beneficiary_);
    }

    function setSigner(address signer, bool trusted) external onlyOwner {
        signers[signer] = trusted;
        emit SignerChanged(signer, trusted);
    }

    function setDefaultResolver(address resolver) external onlyOwner {
        defaultResolver = resolver;
        emit DefaultResolverChanged(resolver);
    }

    function setIdentityRegistry(IIdentityRegistry identityRegistry_) external onlyOwner {
        if (address(identityRegistry_) == address(0)) revert ZeroAddress();
        identityRegistry = identityRegistry_;
        emit IdentityRegistryChanged(address(identityRegistry_));
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ---------------------------------------------------------------- internal

    function _checkLabel(string calldata label) internal pure {
        if (!validLabel(label)) revert InvalidLabel(label);
    }

    function _checkDuration(uint64 duration) internal pure {
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration(duration);
    }

    /// @dev Shared by claim and renew: signed attestation for this caller, then on-chain agent ownership
    ///      when the agent lives on this chain.
    function _checkEligibility(string calldata label, Attestation calldata att) internal {
        if (att.deadline < block.timestamp) revert AttestationExpired(att.deadline);
        if (att.claimer != msg.sender) revert WrongClaimer(att.claimer);
        if (usedNonces[att.nonce]) revert NonceUsed(att.nonce);
        address signer = ECDSA.recover(claimDigest(label, att), att.signature);
        if (!signers[signer]) revert UnknownSigner(signer);
        usedNonces[att.nonce] = true;
        if (att.agentChainId == block.chainid) {
            address agentOwner = identityRegistry.ownerOf(att.agentId);
            if (agentOwner != msg.sender) revert NotAgentOwner(att.agentId, agentOwner);
        }
    }

    function _collect(uint64 duration) internal returns (uint256 paid) {
        paid = price(duration);
        if (paid > 0) paymentToken.safeTransferFrom(msg.sender, beneficiary, paid);
    }
}
