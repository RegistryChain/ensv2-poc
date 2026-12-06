// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IExtendedResolver} from "./IExtendedResolver.sol";
import {SignatureVerifier} from "./SignatureVerifier.sol";

interface IResolverService {
    function resolve(bytes calldata name, bytes calldata data)
        external
        view
        returns (bytes memory result, uint64 expires, bytes memory sig);
}

/**
 * @title EntityResolver
 * @notice Entity.ID offchain resolver for ENSv2 (EID-800). Every query goes to a CCIP-Read
 *         gateway (EIP-3668) and the signed answer is checked against a set of trusted signers.
 *         Based on `OffchainResolver` of ensdomains/offchain-resolver (commit 099b7e9); differences:
 *         - owner-managed gateway URLs and signers (OpenZeppelin Ownable), with events;
 *         - the callback rejects an answer whose extraData names another resolver (`WrongSender`),
 *           so a signature is only ever accepted for `address(this)`;
 *         - legacy getters `addr`, `addr(coinType)`, `text`, `contenthash` for clients without
 *           ENSIP-10; their callback returns the raw ABI result so the getter's return type decodes.
 *         Wildcard: any name is forwarded to the gateway; there are no onchain name checks.
 *         See SignatureVerifier.sol for the digest and how it differs from the V1 DatabaseResolver.
 */
contract EntityResolver is IExtendedResolver, IERC165, Ownable {
    string[] private _urls;
    mapping(address => bool) public signers;

    event UrlsChanged(string[] urls);
    event SignerChanged(address indexed signer, bool trusted);

    error OffchainLookup(
        address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData
    );
    error InvalidSigner(address signer);
    error WrongSender(address sender);
    error NoUrls();

    constructor(address owner_, string[] memory urls_, address[] memory signers_) Ownable(owner_) {
        _setUrls(urls_);
        for (uint256 i = 0; i < signers_.length; i++) {
            signers[signers_[i]] = true;
            emit SignerChanged(signers_[i], true);
        }
    }

    // ---------------------------------------------------------------- admin

    function urls() external view returns (string[] memory) {
        return _urls;
    }

    function setUrls(string[] calldata urls_) external onlyOwner {
        _setUrls(urls_);
    }

    function setSigner(address signer, bool trusted) external onlyOwner {
        signers[signer] = trusted;
        emit SignerChanged(signer, trusted);
    }

    function _setUrls(string[] memory urls_) private {
        if (urls_.length == 0) revert NoUrls();
        _urls = urls_;
        emit UrlsChanged(urls_);
    }

    // ---------------------------------------------------------------- resolution

    function makeSignatureHash(
        address target,
        uint64 expires,
        bytes memory request,
        bytes memory result
    ) external pure returns (bytes32) {
        return SignatureVerifier.makeSignatureHash(target, expires, request, result);
    }

    /**
     * @notice Resolves a name, as specified by ENSIP-10.
     * @param name The DNS-encoded name to resolve.
     * @param data The ABI encoded call for the underlying profile function (addr, text, ...).
     */
    function resolve(bytes calldata name, bytes calldata data)
        external
        view
        override
        returns (bytes memory)
    {
        _lookup(abi.encodeWithSelector(IResolverService.resolve.selector, name, data));
    }

    function addr(bytes32) external view returns (address) {
        _lookup(msg.data);
    }

    function addr(bytes32, uint256) external view returns (bytes memory) {
        _lookup(msg.data);
    }

    function text(bytes32, string calldata) external view returns (string memory) {
        _lookup(msg.data);
    }

    function contenthash(bytes32) external view returns (bytes memory) {
        _lookup(msg.data);
    }

    /**
     * @notice EIP-3668 callback: checks the gateway signature and expiry and returns the result.
     * @param response ABI encoded `(bytes result, uint64 expires, bytes sig)` from the gateway.
     * @param extraData `abi.encode(callData, address(this))` as set in the OffchainLookup.
     */
    function resolveWithProof(bytes calldata response, bytes calldata extraData)
        external
        view
        returns (bytes memory)
    {
        (bytes memory request, address sender) = abi.decode(extraData, (bytes, address));
        if (sender != address(this)) revert WrongSender(sender);
        (address signer, bytes memory result) = SignatureVerifier.verify(extraData, response);
        if (!signers[signer]) revert InvalidSigner(signer);
        if (bytes4(request) != IResolverService.resolve.selector) {
            // Legacy getter: hand back the profile's own return data, not a `bytes` wrapper.
            assembly {
                return(add(result, 32), mload(result))
            }
        }
        return result;
    }

    function supportsInterface(bytes4 interfaceId) external pure override returns (bool) {
        return interfaceId == type(IERC165).interfaceId // 0x01ffc9a7
            || interfaceId == type(IExtendedResolver).interfaceId // 0x9061b923 ENSIP-10
            || interfaceId == 0x3b3b57de // addr(bytes32)
            || interfaceId == 0xf1cb7e06 // addr(bytes32,uint256)
            || interfaceId == 0x59d1d43c // text(bytes32,string)
            || interfaceId == 0xbc1c58d1; // contenthash(bytes32)
    }

    function _lookup(bytes memory callData) private view {
        revert OffchainLookup(
            address(this),
            _urls,
            callData,
            this.resolveWithProof.selector,
            abi.encode(callData, address(this))
        );
    }
}
