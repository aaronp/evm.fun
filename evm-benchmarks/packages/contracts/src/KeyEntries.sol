// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "./Guarded.sol";

/// What a key is: its public key, algorithm, name and wallet. Writes are guarded by the policy.
contract KeyEntries is Guarded {
    struct Entry { address key; bytes publicKey; string algorithm; string name; string walletId; uint64 addedAt; }
    Entry[] private _entries;
    mapping(address => uint256) private idx; // 1-based index into _entries, 0 = absent

    event KeyRegistered(address indexed key, string name);
    event KeyUpdated(address indexed key);
    event KeyRemoved(address indexed key);

    constructor(IPolicy p, bytes32 salt) Guarded(p, salt) {}

    function has(address key) public view returns (bool) { return idx[key] != 0; }
    function entries() external view returns (Entry[] memory) { return _entries; }
    function entry(address key) external view returns (Entry memory) { return _entries[_index(key)]; }

    /// `publicKey` is empty or the 65-byte uncompressed key (0x04 || x || y) whose address is `key`.
    function register(address key, bytes calldata publicKey, string calldata algorithm, string calldata name, string calldata walletId) external allowed {
        require(idx[key] == 0, "key exists");
        require(publicKey.length == 0 || (publicKey.length == 65 && publicKey[0] == 0x04 && address(uint160(uint256(keccak256(publicKey[1:])))) == key), "bad public key");
        _entries.push(Entry(key, publicKey, algorithm, name, walletId, uint64(block.timestamp)));
        idx[key] = _entries.length;
        emit KeyRegistered(key, name);
    }

    function update(address key, string calldata name, string calldata walletId) external allowed {
        Entry storage e = _entries[_index(key)];
        e.name = name;
        e.walletId = walletId;
        emit KeyUpdated(key);
    }

    function remove(address key) external allowed {
        uint256 i = _index(key);
        Entry memory last = _entries[_entries.length - 1];
        _entries[i] = last; // swap-and-pop: order is not stable
        idx[last.key] = i + 1;
        _entries.pop();
        delete idx[key];
        emit KeyRemoved(key);
    }

    function _index(address key) private view returns (uint256) {
        uint256 i = idx[key];
        require(i != 0, "no such key");
        return i - 1;
    }
}
