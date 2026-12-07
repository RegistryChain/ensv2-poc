# ens-contracts-v2 (vendored, tests only)

`PermissionedRegistry` and the files it imports, copied unchanged from
[ensdomains/contracts-v2](https://github.com/ensdomains/contracts-v2) at commit `48b3e2d`
(`contracts/src/...`, same paths), the commit the PoC was verified against. Each file is MIT (SPDX header).

Only `test/UniverseRegistrar.t.sol` imports these, to run the registrar against the real ENSv2 registry
code. `src/UniverseRegistrar.sol` talks to the registry through its own minimal interface and does not
import anything from here.

The live mainnet registry (ENS `UserRegistry` implementation `0xC927bCaA77cd7bE283518760896Be0CF3Cfbe08d`, Sourcify)
is newer: same role numbers, plus `isEmancipated()`, which blocks `safeTransferFrom` until no account holds a root
role that can take back a name. `test/EmancipateUniverse.fork.t.sol` runs against that live code on a fork.
