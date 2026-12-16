# Cattail

**Can an assistant reuse a verified answer when the budget changes by one cent?**

A playground needs shade before it can add seating. With a cap of 1,094,999 cents,
Alder leads on the base project. Add one cent and Birch can include shade.
At 1,095,101 cents Alder can include seating too. Two reversals, **one unchanged
search receipt**. The evidence stayed current. The answer went stale.

[Open the interactive example](lab.html) locally, or run the checks below.
Tap **+** once to switch the leader to Birch. Choose **Keep this answer** and
tap **+** again. The leader stays the same, but the saved answer now gets
the second offer wrong. The page illustrates archived data offline.
The Node replay does the actual Knolo verification.

## Try it

Use Node.js 20+ and npm. Tested with Node.js 24.24.0. The first command fetches the
locked dependencies. Everything after installation uses local files and stdio.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
node replay.mjs 1095001
```

The last command accepts a funding cap in whole cents. Here both offers can
provide shade, and Birch leads by a cent. At 1095000 the same scope and leader
apply, but Alder is now outside the cap. Even a cached result from **inside**
the right interval can misstate whether the runner-up fits.

## Check the arithmetic

The [bid tab](bids/pricing/SKILL.md) lists additions. The [addendum](bids/scope/SKILL.md)
requires one common scope. Start at the base, add shade, then seating.
Use the deepest scope where at least one offer fits, including a tie with the cap.
Rank only that scope. A tie for the lowest price requires review.

| Common scope | Alder total | Birch total | Cap range in cents | Lowest |
| --- | ---: | ---: | ---: | --- |
| None affordable | | | 0 to 999,999 | Neither |
| Base | 1,000,000 | 1,010,000 | 1,000,000 to 1,094,999 | Alder |
| Base + shade | 1,095,001 | 1,095,000 | 1,095,000 to 1,095,100 | Birch |
| Base + shade + seating | 1,095,101 | 1,095,300 | 1,095,101 and above | Alder |

At 1,010,300 cents both bidders could include seating **if** they skipped shade.
That would violate the addendum. A checker that only looks for an affordable
sum can accept this error.

## Verify the evidence

Knolo Challenge [#294](https://github.com/HiveForensics-AI/knolo-core/issues/294),
lane 3. Built with `@knolo/box@0.1.2`, queried via `@knolo/mcp@0.2.4`, and
exported, verified and cited with `@knolo/cli@6.2.11`.

```text
sha256     2b675357eb23a8374eff09b5a0a24bbb2d8d1bd72f6ae1c4c828fc707c784198
stateRoot  sha256-c62a5e49740dfaa9486821a904121c011c662900b32ba90ef187cdf0b59ffb8b
```

| Query | Returned evidence | Host action | Receipt | Verify | Cite |
| --- | --- | --- | --- | --- | --- |
| `additions` | Prices only | Hold | [bundle](proof/pricing.receipt.json) | [output](proof/pricing.verify.json) | [output](proof/pricing.cite.json) |
| `Addendum` | Rule only | Hold | [bundle](proof/scope.receipt.json) | [output](proof/scope.verify.json) | [output](proof/scope.cite.json) |
| `Cattail` | Both cards | Compute at the requested cap | [bundle](proof/complete.receipt.json) | [output](proof/complete.verify.json) | [output](proof/complete.cite.json) |

For a direct check of the complete retrieval after installation, run

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify proof/complete.receipt.json --pack proof/skills.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite proof/complete.receipt.json --pack proof/skills.v5
```

[Replay](replay.mjs) rebuilds the image from the cards in a fresh temporary
home and checks its exact bytes against [the supplied image](proof/skills.v5).
It mounts the pin, sends all three queries and exports fresh caller-redacted
bundles. It checks each stored and fresh retrieval, matches returned object IDs
and byte ranges, and compares the complete returned text with the two source
files. Each new receipt gets its own ID and time. The saved citations remain
tied to the exact saved bundles.

## Reuse the check

A verified receipt supports the retrieval. The **cap comes from the host**.
Keep it separate. The checker takes the actual MCP excerpts, the verified
bundle digest, and a request containing project, revision and cap. It reads
the structured final line of each card, checks the roster and column order,
and independently recomputes the result. It rejects a stale cap, a stale
answer with the cap relabeled, a skipped alternate, a higher-priced bidder,
and an otherwise valid answer for the wrong revision. All carry a valid
citation. A retrieval cache can keep the evidence while the host recomputes
the answer for each request.

- [rank.mjs](rank.mjs) computes [intervals](proof/atlas.json) using nonnegative
  integer additions. A missing input stops comparison. Zero is a real price.
- [test.mjs](test.mjs) tests host logic on deliberately edited copies, including
  ties, duplicate rows, unsafe arithmetic and incomplete evidence. It checks
  729 small pricing schedules at seven caps each, including ties and zero additions.
- [lab.mjs](lab.mjs) generates the interactive guide from the fixed CT08
  example and its evidence. It assumes the two example bidders and three scopes.
- [oracle.mjs](oracle.mjs) enumerates all six valid offers at each of 1,095,301
  cap values from zero through the highest offer, independently of the interval
  algorithm. It found no disagreements on this fixture.

All names, prices and rules are fictional. This example evaluates price order
under one stated rule. It cannot establish eligibility, replace required
checks, make an award or show savings. Use only integer amounts within
JavaScript's safe range. A different rule needs its own evaluator.

An AI coding agent produced and tested this pack. The code, example cards,
image and receipts use the [Apache License 2.0](LICENSE).
