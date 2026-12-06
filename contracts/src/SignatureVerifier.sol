// SPDX-License-Identifier: MIT
// Vendored from ensdomains/offchain-resolver@099b7e9 packages/contracts/contracts/SignatureVerifier.sol
// Logic unchanged; only the pragma (OpenZeppelin 5 needs ^0.8.20) and this header differ.
//
// Signing scheme (EID-799 GATE 2 decision):
//   digest = keccak256(abi.encodePacked(hex"1900", target, uint64 expires, keccak256(request), keccak256(result)))
//   signer = ECDSA.recover(digest, sig)   <- the RAW digest, no EIP-191 "\x19Ethereum Signed Message" wrap, no chainId
//
// DEVIATION FROM V1: the V1 DatabaseResolver (Blockful external-resolver fork) recovers over
// ECDSA.toEthSignedMessageHash(digest), i.e. the gateway signs with personal_sign. This verifier
// follows the ENS reference instead, so a V1 gateway signature does NOT verify here and the V2
// gateway signs the raw digest (viem `sign({ hash })`, not `signMessage`). The digest binds the
// resolver address, the expiry, the exact request calldata and the result; chain id is not bound.
pragma solidity ^0.8.20;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

library SignatureVerifier {
    /**
     * @dev Generates a hash for signing/verifying.
     * @param target: The address the signature is for.
     * @param request: The original request that was sent.
     * @param result: The `result` field of the response (not including the signature part).
     */
    function makeSignatureHash(
        address target,
        uint64 expires,
        bytes memory request,
        bytes memory result
    ) internal pure returns (bytes32) {
        return keccak256(
            abi.encodePacked(hex"1900", target, expires, keccak256(request), keccak256(result))
        );
    }

    /**
     * @dev Verifies a signed message returned from a callback.
     * @param request: The original request that was sent.
     * @param response: An ABI encoded tuple of `(bytes result, uint64 expires, bytes sig)`, where `result` is the data to return
     *        to the caller, and `sig` is the (r,s,v) encoded message signature.
     * @return signer: The address that signed this message.
     * @return result: The `result` decoded from `response`.
     */
    function verify(bytes calldata request, bytes calldata response)
        internal
        view
        returns (address, bytes memory)
    {
        (bytes memory result, uint64 expires, bytes memory sig) =
            abi.decode(response, (bytes, uint64, bytes));
        (bytes memory extraData, address sender) = abi.decode(request, (bytes, address));
        address signer = ECDSA.recover(makeSignatureHash(sender, expires, extraData, result), sig);
        require(expires >= block.timestamp, "SignatureVerifier: Signature expired");
        return (signer, result);
    }
}
