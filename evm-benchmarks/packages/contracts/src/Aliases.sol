// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IAdmin { function admin() external view returns (address); function isAdmin(address a) external view returns (bool); }

/// View-alias registry, deployed normally with the chain's ChainAccess address.
/// name -> { contract, recipe id, recipe params, access contract (0 = the chain's ChainAccess) }.
/// Admin is whoever is admin of the chain's ChainAccess (ChainAccess.isAdmin, or admin() on an older one).
contract Aliases {
    address public immutable access;
    struct Alias { string name; address target; string recipe; string params; address access; }
    Alias[] private _all;                       // slot 0
    mapping(bytes32 => uint256) private _idx;   // slot 1: keccak(name) => 1-based index

    constructor(address access_) { access = access_; }

    event Registered(string name, address indexed target, string recipe, address access);
    event Removed(string name);

    /// ChainAccess.isAdmin (a key of a KeyGroup admin); an older ChainAccess without it: its admin() key
    modifier onlyAdmin() { require(_isAdmin(msg.sender), "admin only"); _; }
    function _isAdmin(address a) private view returns (bool) {
        try IAdmin(access).isAdmin(a) returns (bool ok) { return ok; } catch { return a == IAdmin(access).admin(); }
    }

    /// friendly lowercase names: [a-z0-9-], 1..32 chars; "access-controls" is built in
    function validName(string memory n) public pure returns (bool) {
        bytes memory b = bytes(n);
        if (b.length == 0 || b.length > 32 || keccak256(b) == keccak256("access-controls")) return false;
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            if (!((c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "-")) return false;
        }
        return true;
    }

    function register(string calldata name, address target, string calldata recipe, string calldata params, address access) external onlyAdmin {
        require(validName(name), "bad name");
        require(target.code.length != 0, "no contract");
        bytes32 k = keccak256(bytes(name));
        Alias memory a = Alias(name, target, recipe, params, access);
        if (_idx[k] == 0) { _all.push(a); _idx[k] = _all.length; } else _all[_idx[k] - 1] = a; // re-register = update
        emit Registered(name, target, recipe, access);
    }
    function remove(string calldata name) external onlyAdmin {
        bytes32 k = keccak256(bytes(name));
        uint256 i = _idx[k];
        require(i != 0, "no such alias");
        Alias storage last = _all[_all.length - 1];
        _idx[keccak256(bytes(last.name))] = i;
        _all[i - 1] = last;
        _all.pop();
        delete _idx[k];
        delete _meta[k];
        emit Removed(name);
    }
    function get(string calldata name) external view returns (Alias memory a) {
        uint256 i = _idx[keccak256(bytes(name))];
        if (i != 0) a = _all[i - 1];
    }

    /// key => the contracts that reported holding it, with a 1-based position map for swap-and-pop
    mapping(address => address[]) private _groups;
    mapping(address => mapping(address => uint256)) private _gpos;

    /// ponytail: any contract may report, so this lists reporters, not verified key groups; readers filter to listed key groups
    function joined(address key) external {
        if (_gpos[key][msg.sender] != 0) return;
        _groups[key].push(msg.sender);
        _gpos[key][msg.sender] = _groups[key].length;
    }
    function left(address key) external {
        uint256 i = _gpos[key][msg.sender];
        if (i == 0) return;
        address[] storage l = _groups[key];
        address last = l[l.length - 1];
        l[i - 1] = last; // swap-and-pop: order is not stable
        _gpos[key][last] = i;
        l.pop();
        delete _gpos[key][msg.sender];
    }
    function groupsOf(address key) external view returns (address[] memory) { return _groups[key]; }
    function all() external view returns (Alias[] memory) { return _all; }

    /// display metadata JSON ({ label?, icon?, position? }) by keccak(name); kept by name, so remove's swap-and-pop can't misalign it
    mapping(bytes32 => string) private _meta;
    function meta(string calldata name) external view returns (string memory) { return _meta[keccak256(bytes(name))]; }
    function setMeta(string calldata name, string calldata m) external onlyAdmin {
        bytes32 k = keccak256(bytes(name));
        require(_idx[k] != 0, "no such alias");
        _meta[k] = m;
    }
    /// every alias's meta, in all() order
    function metas() external view returns (string[] memory r) {
        r = new string[](_all.length);
        for (uint256 i; i < r.length; i++) r[i] = _meta[keccak256(bytes(_all[i].name))];
    }
}
