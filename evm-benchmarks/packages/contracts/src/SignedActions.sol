// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// EIP-712 signed actions: anyone may submit `act`, which runs `a.data` on this contract as the signer (`_sender()`).
/// Domain: name "mychain", version "1", this chain and contract, and a constructor-given salt (so an action
/// signed for one contract can't be replayed on another at the same address on another chain).
abstract contract SignedActions {
    struct Action { bytes data; bytes32 nonce; uint64 deadline; }

    event Acted(address indexed signer, bytes32 nonce);

    bytes32 private constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract,bytes32 salt)");
    bytes32 private constant ACTION_TYPEHASH = keccak256("Action(bytes data,bytes32 nonce,uint64 deadline)");
    bytes32 private immutable _salt;
    mapping(bytes32 => bool) private _used;
    address private transient _actor; // the signer while `act` runs its self-call, else zero

    constructor(bytes32 salt) { _salt = salt; }

    /// Who is acting: the signer inside `act`, else msg.sender.
    function _sender() internal view returns (address) {
        return msg.sender == address(this) && _actor != address(0) ? _actor : msg.sender;
    }

    function act(Action calldata a, bytes calldata sig) external {
        require(_actor == address(0), "nested act");
        require(block.timestamp <= a.deadline, "expired");
        require(!_used[a.nonce], "nonce used");
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("mychain"), keccak256("1"), block.chainid, address(this), _salt));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domain, keccak256(abi.encode(ACTION_TYPEHASH, keccak256(a.data), a.nonce, a.deadline))));
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecoverCalldata(digest, sig);
        require(err == ECDSA.RecoverError.NoError && signer != address(0), "bad signature");
        _used[a.nonce] = true;
        _actor = signer;
        (bool ok, bytes memory ret) = address(this).call(a.data);
        _actor = address(0);
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
        emit Acted(signer, a.nonce);
    }

    /// EIP-5267.
    function eip712Domain() external view returns (bytes1 fields, string memory name, string memory version, uint256 chainId, address verifyingContract, bytes32 salt, uint256[] memory extensions) {
        return (hex"1f", "mychain", "1", block.chainid, address(this), _salt, new uint256[](0));
    }
}
