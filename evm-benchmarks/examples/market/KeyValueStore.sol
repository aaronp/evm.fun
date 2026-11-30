// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// String keys and values with their own writer list (starts as the deployer).
contract KeyValueStore {
    mapping(string => string) private values;
    mapping(string => bool) private present;
    string[] private _keys;
    address[] private _writers;

    event Set(string key, string value, address indexed by);
    event Removed(string key, address indexed by);
    event Writer(address indexed who, bool added);

    modifier onlyWriter() {
        require(isWriter(msg.sender), "not a writer");
        _;
    }

    constructor() {
        _writers.push(msg.sender);
        emit Writer(msg.sender, true);
    }

    function set(string calldata key, string calldata value) external onlyWriter {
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

    function remove(string calldata key) external onlyWriter {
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

    function addWriter(address who) external onlyWriter {
        if (!isWriter(who)) {
            _writers.push(who);
            emit Writer(who, true);
        }
    }

    function removeWriter(address who) external onlyWriter {
        require(_writers.length > 1, "last writer");
        for (uint256 i = 0; i < _writers.length; i++) {
            if (_writers[i] == who) {
                _writers[i] = _writers[_writers.length - 1];
                _writers.pop();
                emit Writer(who, false);
                return;
            }
        }
    }

    function writers() external view returns (address[] memory) {
        return _writers;
    }

    function isWriter(address who) internal view returns (bool) {
        for (uint256 i = 0; i < _writers.length; i++) {
            if (_writers[i] == who) return true;
        }
        return false;
    }
}
