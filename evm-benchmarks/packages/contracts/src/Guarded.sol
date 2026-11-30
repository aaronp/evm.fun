// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "./IPolicy.sol";
import "./SignedActions.sol";

/// A contract whose `allowed` functions ask a policy, judging the signer of an `act` and a direct caller alike.
abstract contract Guarded is SignedActions {
    IPolicy public immutable policy;
    constructor(IPolicy p, bytes32 salt) SignedActions(salt) { policy = p; }
    modifier allowed() { require(policy.allows(_sender(), address(this), msg.sig), "not allowed"); _; }
}
