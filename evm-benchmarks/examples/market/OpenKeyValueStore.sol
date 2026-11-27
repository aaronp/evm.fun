// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// String keys and values; who may write is left to the chain.
contract OpenKeyValueStore {
    mapping(string => string) private values;
    mapping(string => bool) private present;
    string[] private _keys;

    event Set(string key, string value, address indexed by);
    event Removed(string key, address indexed by);

    function set(string calldata key, string calldata value) external {
        if (!present[key]) {
            present[key] = true;
            _keys.push(key);
        }
        values[key] = value;
        emit Set(key, value, msg.sender);
    }

    function get(string calldata key) external view returns (string memory) {
        return values[key];
    }

    function remove(string calldata key) external {
        require(present[key], "no such key");
        delete present[key];
        delete values[key];
        // ponytail: linear scan, fine for small stores
        for (uint256 i = 0; i < _keys.length; i++) {
            if (keccak256(bytes(_keys[i])) == keccak256(bytes(key))) {
                _keys[i] = _keys[_keys.length - 1];
                _keys.pop();
                break;
            }
        }
        emit Removed(key, msg.sender);
    }

    function keys() external view returns (string[] memory) {
        return _keys;
    }
}
