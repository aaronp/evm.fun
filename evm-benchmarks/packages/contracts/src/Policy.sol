// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "./Guarded.sol";

/// Rules mapping (target, action) to a key set. Lookup: (target, selector), else (target, WRITE), else
/// (chain, WRITE); READ is chain-level only; no rule, or a key set that reverts, is a no. The chain is address(0).
/// The policy guards itself; `bootstrap` may set rules until one governs the policy, and no change may leave the
/// caller unable to call `setRule`.
contract Policy is IPolicy, Guarded {
    bytes4 public constant READ = bytes4(keccak256("mychain.read"));
    bytes4 public constant WRITE = bytes4(keccak256("mychain.write"));
    address public immutable bootstrap;
    Rule[] private _rules;
    mapping(address => mapping(bytes4 => uint256)) private idx; // 1-based index into _rules, 0 = absent

    mapping(IAllows => Rule[]) private _byKey; // rules per key set
    mapping(address => mapping(bytes4 => uint256)) private keyPos; // 1-based index into _byKey[its key set]

    event RuleSet(address indexed target, bytes4 indexed action, IAllows allows);

    constructor(address bootstrap_, bytes32 salt) Guarded(IPolicy(address(this)), salt) { bootstrap = bootstrap_; }

    function rules() external view returns (Rule[] memory) { return _rules; }

    function rulesFor(IAllows keySet) external view returns (Rule[] memory) { return _byKey[keySet]; }

    function ruleOf(address target, bytes4 action) public view returns (IAllows) {
        if (action == READ) return _at(address(0), READ);
        IAllows r = _at(target, action);
        if (address(r) == address(0)) r = _at(target, WRITE);
        if (address(r) == address(0)) r = _at(address(0), WRITE);
        return r;
    }

    function allows(address caller, address target, bytes4 action) public view returns (bool) {
        IAllows r = ruleOf(target, action);
        if (address(r) == address(0)) return false;
        // low-level so a key set without code or with a bad return is a no too
        (bool ok, bytes memory ret) = address(r).staticcall(abi.encodeCall(IAllows.allows, (caller, bytes16(action), target)));
        return ok && ret.length >= 32 && abi.decode(ret, (uint256)) == 1;
    }

    function setRule(address target, bytes4 action, IAllows a) external {
        bool boot = address(ruleOf(address(this), this.setRule.selector)) == address(0);
        require(boot ? _sender() == bootstrap : allows(_sender(), address(this), msg.sig), "not allowed");
        _put(target, action, a);
        if (!boot) _keepAccess();
    }

    function clearRule(address target, bytes4 action) external allowed {
        _put(target, action, IAllows(address(0)));
        _keepAccess();
    }

    function _keepAccess() private view {
        require(allows(_sender(), address(this), this.setRule.selector), "would lock you out");
    }

    function _at(address target, bytes4 action) private view returns (IAllows) {
        uint256 i = idx[target][action];
        return i == 0 ? IAllows(address(0)) : _rules[i - 1].allows;
    }

    /// zero `a` removes the rule
    function _put(address target, bytes4 action, IAllows a) private {
        uint256 i = idx[target][action];
        if (i != 0) {
            IAllows old = _rules[i - 1].allows;
            if (old == a) { emit RuleSet(target, action, a); return; }
            _unlink(old, target, action);
        }
        if (address(a) != address(0)) {
            if (i == 0) { _rules.push(Rule(target, action, a)); idx[target][action] = _rules.length; }
            else _rules[i - 1].allows = a;
            _byKey[a].push(Rule(target, action, a));
            keyPos[target][action] = _byKey[a].length;
        } else if (i != 0) {
            Rule memory last = _rules[_rules.length - 1];
            _rules[i - 1] = last; // swap-and-pop: order is not stable
            idx[last.target][last.action] = i;
            _rules.pop();
            delete idx[target][action];
        }
        emit RuleSet(target, action, a);
    }

    /// swap-and-pop (target, action) out of `k`'s list
    function _unlink(IAllows k, address target, bytes4 action) private {
        Rule[] storage l = _byKey[k];
        uint256 j = keyPos[target][action];
        Rule memory last = l[l.length - 1];
        l[j - 1] = last;
        keyPos[last.target][last.action] = j;
        l.pop();
        delete keyPos[target][action];
    }
}
