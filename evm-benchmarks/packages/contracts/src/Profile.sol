// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IKeyGroup { function isMember(address a) external view returns (bool); }

/// An identity: its own key group (`me`), opaque JSON metadata and other named key groups.
/// Writes come only from members of `me`.
contract Profile {
    address public me;
    string public metadata;
    string[] private _names;
    mapping(string => address) private _group;
    mapping(string => uint256) private idx; // 1-based index into _names, 0 = absent

    event GroupSet(string name, address group);
    event MetadataSet();

    constructor(address me_) { me = me_; }
    modifier onlyMe() { require(IKeyGroup(me).isMember(msg.sender), "me only"); _; }

    function setMetadata(string calldata m) external onlyMe { metadata = m; emit MetadataSet(); }

    /// group = 0 removes the name.
    function setGroup(string calldata name, address group_) external onlyMe {
        require(keccak256(bytes(name)) != keccak256("me"), "me is reserved");
        uint256 i = idx[name];
        if (group_ == address(0)) {
            if (i != 0) {
                string memory last = _names[_names.length - 1];
                _names[i - 1] = last; // swap-and-pop: order is not stable
                idx[last] = i;
                _names.pop();
                delete idx[name];
                delete _group[name];
            }
        } else {
            if (i == 0) { _names.push(name); idx[name] = _names.length; }
            _group[name] = group_;
        }
        emit GroupSet(name, group_);
    }

    function group(string calldata name) external view returns (address) { return _group[name]; }
    function groups() external view returns (string[] memory names, address[] memory addrs) {
        names = _names;
        addrs = new address[](names.length);
        for (uint256 i = 0; i < names.length; i++) addrs[i] = _group[names[i]];
    }
}
