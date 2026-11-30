// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./IAllows.sol";
import "./SignedActions.sol";

/// A set of key addresses that act as one identity; any member can add or remove keys, directly or by a signed `act`.
/// What each key is (public key, name, wallet) lives in KeyEntries.
contract KeyGroup is IAllows, SignedActions {
    struct Key { address key; uint64 addedAt; }
    Key[] private _keys;
    mapping(address => uint256) private idx; // 1-based index into _keys, 0 = absent

    event KeyAdded(address indexed key);
    event KeyRemoved(address indexed key);

    constructor(address key, bytes32 salt) SignedActions(salt) { _add(key); }
    modifier onlyMember() { require(isMember(_sender()), "members only"); _; }

    function isMember(address a) public view returns (bool) { return idx[a] != 0; }
    function keys() external view returns (Key[] memory) { return _keys; }
    function allows(address caller, bytes16, address) external view returns (bool) { return isMember(caller); }
    function members() external view returns (address[] memory out) {
        out = new address[](_keys.length);
        for (uint256 i = 0; i < out.length; i++) out[i] = _keys[i].key;
    }

    function add(address key) external onlyMember {
        require(idx[key] == 0, "key exists");
        _add(key);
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

    function _add(address key) private {
        _keys.push(Key(key, uint64(block.timestamp)));
        idx[key] = _keys.length;
        emit KeyAdded(key);
    }
}
