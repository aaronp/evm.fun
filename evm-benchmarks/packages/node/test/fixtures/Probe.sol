// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Test fixture for the API route: a view that returns its caller, and views that revert.
contract Probe {
    error NotFound(string key);

    function whoami() external view returns (address) { return msg.sender; }

    function fail(string calldata key) external pure returns (string memory) {
        require(bytes(key).length == 0, "no such key");
        return key;
    }

    function failCustom(string calldata key) external pure returns (string memory) { revert NotFound(key); }
}
