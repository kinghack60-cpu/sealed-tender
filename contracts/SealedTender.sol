// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title SealedTender
/// @notice Sealed-bid procurement on BNB Chain. A buyer opens a tender, suppliers
/// submit encrypted bids, and the contract finds the lowest bid by comparing
/// ciphertexts. No bid amount is ever revealed except the winner's, and losing
/// bids stay sealed onchain permanently.
contract SealedTender is ZamaMultiChainConfig {
    struct Bid {
        euint64 amount;
        bool submitted;
    }

    address public immutable buyer;
    uint64 public immutable deadline;
    string public title;

    address[] private _bidders;
    mapping(address => Bid) private _bids;

    euint64 private _lowestBid;
    euint8 private _winnerIndex;
    bool private _hasBid;

    euint64 private _budget;
    bool private _hasBudget;

    bool public finalized;
    euint8 public winnerIndex;
    euint64 public winningBid;
    ebool public withinBudget;

    event TenderOpened(address indexed buyer, string title, uint64 deadline);
    event BudgetSealed(address indexed buyer);
    event BidSubmitted(uint256 indexed index, address indexed bidder);
    event Finalized(uint256 bidCount);
    event AuditorGranted(address indexed auditor);

    error TenderClosed();
    error TenderStillOpen();
    error AlreadyFinalized();
    error NotBuyer();
    error BuyerCannotBid();
    error AlreadyBid();
    error NoBids();
    error DeadlineInPast();

    constructor(string memory title_, uint64 deadline_) {
        if (deadline_ <= block.timestamp) revert DeadlineInPast();
        buyer = msg.sender;
        title = title_;
        deadline = deadline_;
        emit TenderOpened(msg.sender, title_, deadline_);
    }

    /// @notice The buyer seals the maximum they will pay. Nobody else can read it;
    /// it is used at finalisation to answer "was the winning bid inside budget?".
    function sealBudget(externalEuint64 encryptedBudget, bytes calldata inputProof) external {
        if (msg.sender != buyer) revert NotBuyer();
        if (finalized) revert AlreadyFinalized();

        euint64 budget = FHE.fromExternal(encryptedBudget, inputProof);
        _budget = budget;
        _hasBudget = true;

        FHE.allowThis(_budget);
        FHE.allow(_budget, buyer);

        emit BudgetSealed(msg.sender);
    }

    /// @notice Suppliers submit a sealed bid. Each new bid is compared against the
    /// running minimum on ciphertexts, and the winner index is updated with a
    /// select driven by the same encrypted comparison.
    function submitBid(externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        if (block.timestamp > deadline) revert TenderClosed();
        if (finalized) revert AlreadyFinalized();
        if (msg.sender == buyer) revert BuyerCannotBid();
        if (_bids[msg.sender].submitted) revert AlreadyBid();

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        uint256 index = _bidders.length;

        _bids[msg.sender] = Bid({amount: amount, submitted: true});
        _bidders.push(msg.sender);

        if (!_hasBid) {
            _lowestBid = amount;
            _winnerIndex = FHE.asEuint8(uint8(index));
            _hasBid = true;
        } else {
            ebool isLower = FHE.lt(amount, _lowestBid);
            _lowestBid = FHE.select(isLower, amount, _lowestBid);
            _winnerIndex = FHE.select(isLower, FHE.asEuint8(uint8(index)), _winnerIndex);
        }

        // The bidder may decrypt their own bid; nobody else may.
        FHE.allowThis(amount);
        FHE.allow(amount, msg.sender);

        FHE.allowThis(_lowestBid);
        FHE.allowThis(_winnerIndex);

        emit BidSubmitted(index, msg.sender);
    }

    /// @notice Closes the tender. The winner index becomes publicly decryptable,
    /// the winning amount becomes readable by the buyer only, and if a budget was
    /// sealed the contract answers "inside budget?" on ciphertexts.
    function finalize() external {
        if (block.timestamp <= deadline) revert TenderStillOpen();
        if (finalized) revert AlreadyFinalized();
        if (!_hasBid) revert NoBids();

        finalized = true;
        winnerIndex = _winnerIndex;
        winningBid = _lowestBid;

        FHE.allowThis(winnerIndex);
        FHE.makePubliclyDecryptable(winnerIndex);

        FHE.allowThis(winningBid);
        FHE.allow(winningBid, buyer);

        if (_hasBudget) {
            ebool inside = FHE.le(winningBid, _budget);
            withinBudget = inside;
            FHE.allowThis(withinBudget);
            FHE.allow(withinBudget, buyer);
        }

        emit Finalized(_bidders.length);
    }

    /// @notice After the fact, the buyer can let an auditor read every bid so the
    /// process can be checked. Losing bids stay sealed for everyone else, forever.
    function grantAuditor(address auditor) external {
        if (msg.sender != buyer) revert NotBuyer();
        if (!finalized) revert TenderStillOpen();

        for (uint256 i = 0; i < _bidders.length; i++) {
            FHE.allow(_bids[_bidders[i]].amount, auditor);
        }
        FHE.allow(winningBid, auditor);

        emit AuditorGranted(auditor);
    }

    function bidderCount() external view returns (uint256) {
        return _bidders.length;
    }

    function bidderAt(uint256 index) external view returns (address) {
        return _bidders[index];
    }

    function bidOf(address bidder) external view returns (euint64) {
        return _bids[bidder].amount;
    }

    function hasBid(address bidder) external view returns (bool) {
        return _bids[bidder].submitted;
    }

    function isOpen() external view returns (bool) {
        return block.timestamp <= deadline && !finalized;
    }
}
