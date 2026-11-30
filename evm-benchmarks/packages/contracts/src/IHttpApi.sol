// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IHttpApi {
    function target() external view returns (address);
    function routes() external view returns (string memory);
    function canCall(address caller) external view returns (bool);
}
