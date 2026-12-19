# Demo video script (3 minutes, screen recording of the real app)

No narration required: the recording is the app plus short caption cards. If Mohammed wants
voice, the lines below are the script.

| Time | On screen | Caption / line |
| --- | --- | --- |
| 0:00 | Landing page | "Three vendors. One contract. Nobody sees anybody's price." |
| 0:15 | Buyer opens a tender, budget 1000 | "The buyer seals a budget cap. It is encrypted in the browser before it is sent." |
| 0:35 | Chain view table, budget handle | "The chain stores a 32-byte handle, not the number." |
| 0:50 | Supplier A bids 500 | "Supplier A encrypts 500 in the browser." |
| 1:05 | Supplier B bids 300 | "Supplier B bids 300. A never sees it, and neither does the buyer." |
| 1:20 | Supplier C bids 700 | "Supplier C bids 700." |
| 1:35 | Reveal my bid as A | "Each supplier can decrypt their own bid. That is the whole list of who can read it." |
| 1:50 | Rival decryption refused | "A rival asking the KMS for someone else's bid is refused." |
| 2:05 | Finalize | "After the deadline, anyone can finalize. The contract already knows the lowest bid." |
| 2:15 | Winner reveal: #1, 300, inside budget | "The winner index is public. The price is readable by the buyer only." |
| 2:35 | Grant auditor, auditor reveals 500/300/700 | "The buyer can open the book to a named auditor. Losing prices stay sealed for everyone else." |
| 2:50 | Repo, tests passing | "Contract, tests, app: <repo>. Built for the BNB Chain Privacy Hackathon, Zama track." |

Recording: `node scripts/record-demo.mjs` drives the app with Playwright and writes the
video. Every action in the video is a real transaction on BSC testnet.
