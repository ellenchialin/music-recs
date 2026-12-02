# Exercise 4: Scaling similarity scores to 0–1

> Solved by Claude on request (2026-12-02); `server/utils/scale-scores.ts` has the answer. To practice anyway, replace the function body with `throw new Error("TODO: exercise 4")` and start below.

About 20 minutes. One new concept: **scaling by the maximum**, turning raw numbers into shares of the largest one, so lists measured on different scales can be compared.

## Why this function exists

ListenBrainz says how similar two artists are with a raw score that grows with how much data it has on the seed. From the recorded fixture (`server/listenbrainz/fixtures/similar-two-artists.json`):

| Seed | Best match | Its score |
|---|---|---|
| Nubya Garcia | Moses Boyd | 376 |
| Jungle | (somewhere in its list) | 1242 |

Recommending for both seeds merges their lists. With raw scores, Jungle's ordinary matches (400 or so) would beat Nubya Garcia's best (376) just because Jungle has more listeners on ListenBrainz. Scaled per list, each seed's best match is 1 and the rest are shares of it, so both seeds count equally. The `mb_artist_similar.match` column stores the result and only accepts 0 to 1.

> **Frontend analogy**: a bar chart. Each bar's width is `value / max * 100%`, so the longest bar fills the row whatever the units are. Two charts with different units still both have one full bar.

## Getting started

```bash
pnpm vitest --project unit scale-scores
```

6 tests are red with the message `TODO: exercise 4`.

The file to write is `server/utils/scale-scores.ts`. The rules are in the comment above the function. **Read the tests first**: each `it` names the rule it checks.

The cache module that stores similar lists (`server/cache/artists.ts`) calls this function, so its similar-list tests in `server/cache/artists.db.test.ts` are red too until you're done. They go green with yours.

## Step 1: Experiment first (5 minutes)

**Before running each line, write down your prediction**, then run it and compare.

```bash
node -e 'console.log(Math.max(376, 188, 94), Math.max(...[376, 188, 94]))'
```

**Prediction**: are both the same? Why does the second need `...`?

```bash
node -e 'console.log(Math.max(...[]))'
```

**Prediction**: what is the largest number of an empty list?

```bash
node -e 'console.log(0 / 0, 5 / 0, [0, 0].map((s) => s / 0))'
```

**Prediction**: what does dividing by zero give in JavaScript? Would the database accept it as a value between 0 and 1?

## Step 2: Write it (10 minutes)

Make the tests green one at a time, in the order they're written.

### Hints (open one only when stuck)

<details>
<summary>Hint 1: the shape</summary>

Find the largest score once, then `map` every score to its share of it. `map` keeps the length and order for free.
</details>

<details>
<summary>Hint 2: the empty list</summary>

Step 1 showed what `Math.max` gives for no numbers. Does `map` over an empty list even call your function?
</details>

<details>
<summary>Hint 3: the zero case</summary>

Check the largest score before dividing. If it isn't above 0, every share is 0.
</details>

## Step 3: Check (5 minutes)

```bash
pnpm vitest --project unit scale-scores
```

```bash
pnpm vitest --project db server/cache/artists.db.test.ts
```

The first is your 6 tests; the second shows the cache storing scaled scores (run `pnpm db:up` first). Then, as always: what if a score were negative? ListenBrainz doesn't send any today. Write down what your function would return, and whether the database would accept it.
