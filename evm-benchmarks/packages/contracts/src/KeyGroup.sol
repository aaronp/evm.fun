// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// A set of public keys (with metadata) that act as one identity; any member can add or remove keys.
contract KeyGroup {
    struct Key { address key; string algorithm; string name; string signingUrl; uint64 addedAt; }
    Key[] private _keys;
    mapping(address => uint256) private idx; // 1-based index into _keys, 0 = absent

    event KeyAdded(address indexed key, string name);
    event KeyRemoved(address indexed key);

    constructor(address key, string memory algorithm, string memory name, string memory signingUrl) {
        _add(key, algorithm, name, signingUrl);
    }
    modifier onlyMember() { require(isMember(msg.sender), "members only"); _; }

    function isMember(address a) public view returns (bool) { return idx[a] != 0; }
    function keys() external view returns (Key[] memory) { return _keys; }

    function add(address key, string calldata algorithm, string calldata name, string calldata signingUrl) external onlyMember {
        require(idx[key] == 0, "key exists");
        _add(key, algorithm, name, signingUrl);
    }
    function remove(address key) external onlyMember {
        uint256 i = idx[key];
        require(i != 0, "no such key");
        require(_keys.length > 1, "last key");
        Key memory last = _keys[_keys.length - 1];
        _keys[i - 1] = last; // swap-and-pop: order is not stable
        idx[last.key] = i;
        _keys.pop();
        delete idx[key];
        emit KeyRemoved(key);
    }

    function _add(address key, string memory algorithm, string memory name, string memory signingUrl) private {
        _keys.push(Key(key, algorithm, name, signingUrl, uint64(block.timestamp)));
        idx[key] = _keys.length;
        emit KeyAdded(key, name);
    }
}
