// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {EntityResolver, IResolverService} from "../src/EntityResolver.sol";

contract EntityResolverTest is Test {
    EntityResolver resolver;

    uint256 signerKey = 0xA11CE;
    address signer;
    address safe = makeAddr("safe");
    string constant URL = "https://gateway.example/{sender}/{data}.json";

    // dnsEncode("uni.eth") and namehash("uni.eth")
    bytes constant NAME = hex"03756e690365746800";
    bytes32 constant NODE = 0xc44f133e6a0785c89ed8a1c8652b9f02221b6590bc0f1453f4e54bdd79e54439;

    event UrlsChanged(string[] urls);
    event SignerChanged(address indexed signer, bool trusted);

    function setUp() public {
        signer = vm.addr(signerKey);
        resolver = new EntityResolver(safe, _urls(URL), _addrs(signer));
        vm.warp(1_800_000_000);
    }

    // ------------------------------------------------------------ helpers

    function _urls(string memory u) internal pure returns (string[] memory a) {
        a = new string[](1);
        a[0] = u;
    }

    function _addrs(address x) internal pure returns (address[] memory a) {
        a = new address[](1);
        a[0] = x;
    }

    function _textCall() internal pure returns (bytes memory) {
        return abi.encodeWithSignature("text(bytes32,string)", NODE, "name");
    }

    function _request(bytes memory inner) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IResolverService.resolve.selector, NAME, inner);
    }

    function _sign(
        uint256 key,
        address target,
        uint64 expires,
        bytes memory request,
        bytes memory result
    ) internal view returns (bytes memory) {
        bytes32 digest = resolver.makeSignatureHash(target, expires, request, result);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _response(
        uint256 key,
        address target,
        uint64 expires,
        bytes memory request,
        bytes memory result
    ) internal view returns (bytes memory) {
        return abi.encode(result, expires, _sign(key, target, expires, request, result));
    }

    function _expires() internal view returns (uint64) {
        return uint64(block.timestamp + 3600);
    }

    // ------------------------------------------------------------ OffchainLookup

    function test_resolve_revertsOffchainLookup() public {
        bytes memory request = _request(_textCall());
        vm.expectRevert(
            abi.encodeWithSelector(
                EntityResolver.OffchainLookup.selector,
                address(resolver),
                _urls(URL),
                request,
                EntityResolver.resolveWithProof.selector,
                abi.encode(request, address(resolver))
            )
        );
        resolver.resolve(NAME, _textCall());
    }

    function test_resolve_wildcardSubnameForwarded() public {
        bytes memory sub = hex"04616c696365" hex"03756e690365746800"; // alice.uni.eth
        bytes memory request =
            abi.encodeWithSelector(IResolverService.resolve.selector, sub, _textCall());
        vm.expectRevert(
            abi.encodeWithSelector(
                EntityResolver.OffchainLookup.selector,
                address(resolver),
                _urls(URL),
                request,
                bytes4(0xf4d4d2f8),
                abi.encode(request, address(resolver))
            )
        );
        resolver.resolve(sub, _textCall());
    }

    function test_legacyGetters_revertOffchainLookupWithOwnCalldata() public view {
        bytes[4] memory calls = [
            abi.encodeWithSignature("addr(bytes32)", NODE),
            abi.encodeWithSignature("addr(bytes32,uint256)", NODE, uint256(60)),
            abi.encodeWithSignature("text(bytes32,string)", NODE, "url"),
            abi.encodeWithSignature("contenthash(bytes32)", NODE)
        ];
        for (uint256 i = 0; i < calls.length; i++) {
            (bool ok, bytes memory ret) = address(resolver).staticcall(calls[i]);
            assertFalse(ok);
            assertEq(
                ret,
                abi.encodeWithSelector(
                    EntityResolver.OffchainLookup.selector,
                    address(resolver),
                    _urls(URL),
                    calls[i],
                    EntityResolver.resolveWithProof.selector,
                    abi.encode(calls[i], address(resolver))
                )
            );
        }
    }

    function test_unsupportedSelector_reverts() public view {
        (bool ok,) = address(resolver).staticcall(abi.encodeWithSignature("pubkey(bytes32)", NODE));
        assertFalse(ok);
    }

    // ------------------------------------------------------------ callback

    function test_resolveWithProof_validResponse() public view {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        bytes memory out = resolver.resolveWithProof(
            _response(signerKey, address(resolver), _expires(), request, result),
            abi.encode(request, address(resolver))
        );
        assertEq(out, result);
        assertEq(abi.decode(out, (string)), "Uniswap");
    }

    function test_resolveWithProof_legacyGetterReturnsRawResult() public view {
        bytes memory request = abi.encodeWithSignature("addr(bytes32)", NODE);
        address want = address(0x848cE069f1f4F1A8f2A422eb2c849B5DE29Ef5fE);
        bytes memory result = abi.encode(want);
        (bool ok, bytes memory ret) = address(resolver)
            .staticcall(
                abi.encodeCall(
                    EntityResolver.resolveWithProof,
                    (
                        _response(signerKey, address(resolver), _expires(), request, result),
                        abi.encode(request, address(resolver))
                    )
                )
            );
        assertTrue(ok);
        assertEq(abi.decode(ret, (address)), want);
    }

    function test_resolveWithProof_wrongSigner_reverts() public {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        uint256 otherKey = 0xB0B;
        bytes memory response = _response(otherKey, address(resolver), _expires(), request, result);
        vm.expectRevert(
            abi.encodeWithSelector(EntityResolver.InvalidSigner.selector, vm.addr(otherKey))
        );
        resolver.resolveWithProof(response, abi.encode(request, address(resolver)));
    }

    function test_resolveWithProof_expired_reverts() public {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        uint64 expires = uint64(block.timestamp - 1);
        bytes memory response = _response(signerKey, address(resolver), expires, request, result);
        vm.expectRevert(bytes("SignatureVerifier: Signature expired"));
        resolver.resolveWithProof(response, abi.encode(request, address(resolver)));
    }

    function test_resolveWithProof_expiresNow_accepted() public view {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        uint64 expires = uint64(block.timestamp);
        resolver.resolveWithProof(
            _response(signerKey, address(resolver), expires, request, result),
            abi.encode(request, address(resolver))
        );
    }

    function test_resolveWithProof_tamperedResult_reverts() public {
        bytes memory request = _request(_textCall());
        uint64 expires = _expires();
        bytes memory sig =
            _sign(signerKey, address(resolver), expires, request, abi.encode("Uniswap"));
        bytes memory forged = abi.encode(abi.encode("Evil"), expires, sig);
        vm.expectPartialRevert(EntityResolver.InvalidSigner.selector);
        resolver.resolveWithProof(forged, abi.encode(request, address(resolver)));
    }

    function test_resolveWithProof_tamperedExpiry_reverts() public {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        uint64 expires = _expires();
        bytes memory sig = _sign(signerKey, address(resolver), expires, request, result);
        vm.expectPartialRevert(EntityResolver.InvalidSigner.selector);
        resolver.resolveWithProof(
            abi.encode(result, expires + 1 days, sig), abi.encode(request, address(resolver))
        );
    }

    function test_resolveWithProof_tamperedCallData_reverts() public {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        bytes memory response = _response(signerKey, address(resolver), _expires(), request, result);
        bytes memory otherRequest =
            _request(abi.encodeWithSignature("text(bytes32,string)", NODE, "url"));
        vm.expectPartialRevert(EntityResolver.InvalidSigner.selector);
        resolver.resolveWithProof(response, abi.encode(otherRequest, address(resolver)));
    }

    function test_resolveWithProof_signedForOtherResolver_reverts() public {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        address other = makeAddr("otherResolver");
        bytes memory response = _response(signerKey, other, _expires(), request, result);
        // extraData naming the other resolver is refused outright ...
        vm.expectRevert(abi.encodeWithSelector(EntityResolver.WrongSender.selector, other));
        resolver.resolveWithProof(response, abi.encode(request, other));
        // ... and with extraData naming this resolver the signature no longer matches.
        vm.expectPartialRevert(EntityResolver.InvalidSigner.selector);
        resolver.resolveWithProof(response, abi.encode(request, address(resolver)));
    }

    function test_resolveWithProof_malformedSignature_reverts() public {
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        vm.expectRevert();
        resolver.resolveWithProof(
            abi.encode(result, _expires(), hex"1234"), abi.encode(request, address(resolver))
        );
    }

    // ------------------------------------------------------------ shared vector

    /// The gateway's TypeScript signer produced test/vectors/sign.json; the contract must agree byte for byte.
    function test_sharedVector_gatewaySignatureVerifies() public {
        string memory json =
            vm.readFile(string.concat(vm.projectRoot(), "/../test/vectors/sign.json"));
        address target = vm.parseJsonAddress(json, ".sender");
        address vecSigner = vm.parseJsonAddress(json, ".signer");
        bytes memory request = vm.parseJsonBytes(json, ".request");
        bytes memory result = vm.parseJsonBytes(json, ".result");
        uint64 expires = uint64(vm.parseJsonUint(json, ".expires"));
        bytes32 digest = vm.parseJsonBytes32(json, ".digest");

        assertEq(resolver.makeSignatureHash(target, expires, request, result), digest);
        assertEq(vm.addr(vm.parseJsonUint(json, ".privateKey")), vecSigner);

        deployCodeTo(
            "EntityResolver.sol:EntityResolver",
            abi.encode(safe, _urls(URL), _addrs(vecSigner)),
            target
        );
        vm.warp(expires - 1);
        bytes memory out = EntityResolver(target)
            .resolveWithProof(
                vm.parseJsonBytes(json, ".response"), vm.parseJsonBytes(json, ".extraData")
            );
        assertEq(abi.decode(out, (string)), vm.parseJsonString(json, ".value"));
    }

    // ------------------------------------------------------------ admin

    function test_constructor_setsState() public view {
        assertEq(resolver.owner(), safe);
        assertTrue(resolver.signers(signer));
        assertEq(resolver.urls().length, 1);
        assertEq(resolver.urls()[0], URL);
    }

    function test_constructor_rejectsEmptyUrls() public {
        vm.expectRevert(EntityResolver.NoUrls.selector);
        new EntityResolver(safe, new string[](0), _addrs(signer));
    }

    function test_setUrls_ownerOnly_emits() public {
        string[] memory next = new string[](2);
        next[0] = "https://a.example/{sender}/{data}.json";
        next[1] = "https://b.example/";
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this))
        );
        resolver.setUrls(next);

        vm.expectEmit(address(resolver));
        emit UrlsChanged(next);
        vm.prank(safe);
        resolver.setUrls(next);
        assertEq(resolver.urls()[1], "https://b.example/");

        vm.prank(safe);
        vm.expectRevert(EntityResolver.NoUrls.selector);
        resolver.setUrls(new string[](0));
    }

    function test_setSigner_ownerOnly_emits() public {
        address next = makeAddr("nextSigner");
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this))
        );
        resolver.setSigner(next, true);

        vm.expectEmit(true, false, false, true, address(resolver));
        emit SignerChanged(next, true);
        vm.prank(safe);
        resolver.setSigner(next, true);
        assertTrue(resolver.signers(next));

        vm.prank(safe);
        resolver.setSigner(signer, false);
        assertFalse(resolver.signers(signer));
    }

    function test_revokedSigner_rejected() public {
        vm.prank(safe);
        resolver.setSigner(signer, false);
        bytes memory request = _request(_textCall());
        bytes memory result = abi.encode("Uniswap");
        bytes memory response = _response(signerKey, address(resolver), _expires(), request, result);
        vm.expectRevert(abi.encodeWithSelector(EntityResolver.InvalidSigner.selector, signer));
        resolver.resolveWithProof(response, abi.encode(request, address(resolver)));
    }

    // ------------------------------------------------------------ ERC-165

    function test_supportsInterface() public view {
        bytes4[6] memory ids = [
            bytes4(0x01ffc9a7),
            bytes4(0x9061b923),
            bytes4(0x3b3b57de),
            bytes4(0xf1cb7e06),
            bytes4(0x59d1d43c),
            bytes4(0xbc1c58d1)
        ];
        for (uint256 i = 0; i < ids.length; i++) {
            assertTrue(resolver.supportsInterface(ids[i]));
        }
        assertFalse(resolver.supportsInterface(0xffffffff));
        assertFalse(resolver.supportsInterface(0x582de3e7)); // ERC-7996 supportsFeature: deliberately not implemented
    }
}
