// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./SignedActions.sol";

interface IKeyGroup { function isMember(address a) external view returns (bool); }
interface IProfile { function me() external view returns (address); }

/// Session keys a Profile approved: each is bound to one site, expires, and may read/write only granted targets.
/// Writes come only from members of the Profile's `me`, directly or by a signed `act`.
contract Session is SignedActions {
    struct Grant { address target; bool read; bool write; }
    struct Info { address key; bytes32 siteHash; uint64 expiry; bool chainWrite; Grant[] grants; address approvedBy; uint64 approvedAt; bool revoked; }

    address public profile;
    address[] private _keys;
    mapping(address => uint256) private idx; // 1-based index into _keys, 0 = absent
    mapping(address => Info) private _info;

    event Approved(address indexed key, bytes32 siteHash, uint64 expiry);
    event Revoked(address indexed key);

    constructor(address profile_, bytes32 salt) SignedActions(salt) { profile = profile_; }
    modifier onlyMe() { require(IKeyGroup(IProfile(profile).me()).isMember(_sender()), "me only"); _; }

    /// Re-approving a key replaces its session (and clears revoked), but only for the same site.
    function approve(address key, bytes32 siteHash, uint64 expiry, bool chainWrite, Grant[] calldata grants) external onlyMe {
        require(expiry > block.timestamp, "bad expiry");
        require(grants.length <= 32, "too many grants");
        Info storage s = _info[key];
        if (idx[key] == 0) { _keys.push(key); idx[key] = _keys.length; }
        else require(s.siteHash == siteHash, "key belongs to another site");
        s.key = key;
        s.siteHash = siteHash;
        s.expiry = expiry;
        s.chainWrite = chainWrite;
        delete s.grants;
        for (uint256 i = 0; i < grants.length; i++) s.grants.push(grants[i]);
        s.approvedBy = _sender();
        s.approvedAt = uint64(block.timestamp);
        s.revoked = false;
        emit Approved(key, siteHash, expiry);
    }

    function revoke(address key) external onlyMe {
        require(idx[key] != 0, "no such session");
        _info[key].revoked = true;
        emit Revoked(key);
    }

    function get(address key) external view returns (Info memory) { return _info[key]; }
    function all() external view returns (Info[] memory out) {
        out = new Info[](_keys.length);
        for (uint256 i = 0; i < _keys.length; i++) out[i] = _info[_keys[i]];
    }

    /// `at` is the caller's clock (the worker's), not block.timestamp.
    function allows(address key, address target, bool write, uint64 at) external view returns (bool) {
        Info storage s = _info[key];
        if (s.revoked || at >= s.expiry || (write && !s.chainWrite)) return false;
        for (uint256 i = 0; i < s.grants.length; i++) {
            Grant storage g = s.grants[i];
            if (g.target == target) return write ? g.write : g.read;
        }
        return false;
    }
}
