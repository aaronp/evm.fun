// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./IHttpApi.sol";

/// Serves a contract's view functions over HTTP routes, to the people the admin chooses.
contract HttpApi is IHttpApi {
    address public admin;
    address public immutable target;
    string private _routes;
    address[] private _editors;
    address[] private _callers;
    mapping(address => bool) private isEditor;
    mapping(address => bool) private isCaller;

    event RoutesSet();
    event Access(address indexed who, string role, bool on);

    modifier onlyAdmin() {
        require(msg.sender == admin, "admin only");
        _;
    }

    constructor(address target_, string memory routes_) {
        admin = msg.sender;
        target = target_;
        _routes = routes_;
    }

    function routes() external view returns (string memory) {
        return _routes;
    }

    function setRoutes(string calldata r) external {
        require(canEdit(msg.sender), "editors only");
        _routes = r;
        emit RoutesSet();
    }

    function setAdmin(address a) external onlyAdmin {
        admin = a;
    }

    function setEditor(address a, bool on) external onlyAdmin {
        _set(_editors, isEditor, a, on);
        emit Access(a, "editor", on);
    }

    function setCaller(address a, bool on) external onlyAdmin {
        _set(_callers, isCaller, a, on);
        emit Access(a, "caller", on);
    }

    function editors() external view returns (address[] memory) {
        return _editors;
    }

    function callers() external view returns (address[] memory) {
        return _callers;
    }

    function canEdit(address a) public view returns (bool) {
        return a == admin || isEditor[a];
    }

    function canCall(address a) public view returns (bool) {
        return canEdit(a) || isCaller[a];
    }

    function _set(address[] storage list, mapping(address => bool) storage flag, address a, bool on) private {
        if (flag[a] == on) return;
        flag[a] = on;
        if (on) {
            list.push(a);
            return;
        }
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == a) {
                list[i] = list[list.length - 1];
                list.pop();
                return;
            }
        }
    }
}
