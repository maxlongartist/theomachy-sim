# THEOMACHY · Deterministic simulation

How can a server check a game result without trusting the score sent by the client?

This TypeScript package contains the simulation and replay protocol from THEOMACHY. A run begins with a seed and starting conditions. The [transcript](src/transcript.ts) captures inputs and choices so the simulation can reconstruct the outcome. A [state commitment](src/commit.ts) binds the result to the underlying state.

## Run the checks

Use Node.js 22 from the repository root.

```sh
npm ci --ignore-scripts
npm test
```

| Suite | What to inspect |
| --- | --- |
| [Transcript](test/transcript.ts) | Round trips and rejection of inconsistent replay data |
| [Commitment](test/commitment.ts) | State changes that affect the digest and standard SHA-256 test vectors |
| [Integer behavior](test/integers.ts) | Numeric invariants during simulation |

Replay consistency alone cannot establish who supplied an input. Authentication, ticket issuance, contracts, wallets, deployment configuration and the graphical client are outside this package. The asset URL is a placeholder.
