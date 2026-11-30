// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./IAllows.sol";

struct Rule { address target; bytes4 action; IAllows allows; }

/// Who may call `action` on `target`. See Policy for the lookup.
interface IPolicy {
    function allows(address caller, address target, bytes4 action) external view returns (bool);
    function ruleOf(address target, bytes4 action) external view returns (IAllows); // resolved, zero = none
    function rules() external view returns (Rule[] memory);
}
