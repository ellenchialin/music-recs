<script setup lang="ts">
import { AnimatePresence, motion } from "motion-v";
import { DEFAULT_POPULARITY, type Popularity } from "~~/shared/types/popularity";
import type { ArtistRef } from "~~/shared/types/artist";
import type { RecommendationsResult, SeedNotFoundData } from "~~/shared/types/recommendations";
import type { Suggestion } from "~~/shared/utils/suggestion-match";
import type { CrateCard } from "~/components/RecordCrate.vue";
import { cardId, withPreviews } from "~/utils/card-previews";
import { reasonStateFor, type LevelReasons } from "~/utils/reason-state";
import { readSse } from "~/utils/sse";
import { canExplore, excludedFor, type Trail } from "~/utils/explore-trail";
import {
  homeLocation,
  parseRecommendationsQuery,
  recommendationsLocation,
  seedsLabel,
  tasteCheckLocation,
} from "~/utils/recommendations-route";

// /recommendations?seed=…&mbid=…&explore=…&exploreMbid=…&popularity=…: the URL decides everything,
// so Back goes up a level. Artists are fetched by MBID; a seed with only a name (an old link, or a
// By vibe pick) is resolved first by asking the visitor which artist it meant

const route = useRoute();
const router = useRouter();
const query = computed(() => parseRecommendationsQuery(route.query));

// Every level fetched so far, keyed by seeds + path + slider setting, so going back never refetches.
// useState also carries server-fetched results to the browser
const levels = useState<Record<string, RecommendationsResult>>("recommendation-levels", () => ({}));
// The record being viewed on each level
const viewing = useState<Record<string, number>>("recommendation-viewing", () => ({}));
const levelKey = (seeds: ArtistRef[], path: ArtistRef[], popularity: Popularity) =>
  JSON.stringify([seeds.map((s) => s.mbid), path.map((a) => a.mbid), popularity]);

const api = useApiFetch();

// unresolved: a seed with only a name, and the artists it could mean, for the visitor to choose
type Unresolved = { seed: ArtistRef; matches: Suggestion[] };
type Loaded = { trail: Trail; notFound: SeedNotFoundData | null; unresolved: Unresolved | null; failed: boolean; rateLimited: boolean };

// The query each level was fetched with; /api/reasons is asked with the same one
type LevelQuery = { seed: string | string[]; exclude?: string[]; popularity?: Popularity };
const levelQueries = useState<Record<string, LevelQuery>>("recommendation-queries", () => ({}));

// Level 0 uses the user's seeds; deeper levels use one artist and exclude everything shown above
async function fetchLevel(seeds: ArtistRef[], path: ArtistRef[], above: Trail, popularity: Popularity): Promise<RecommendationsResult> {
  const key = levelKey(seeds, path, popularity);
  const cached = levels.value[key];
  if (cached) return cached;
  const artist = path.at(-1);
  const levelQuery: LevelQuery = {
    ...(artist ? { seed: artist.mbid!, exclude: excludedFor(above, seeds) } : { seed: seeds.map((s) => s.mbid!) }),
    ...(popularity === DEFAULT_POPULARITY ? {} : { popularity }),
  };
  const result = await api<RecommendationsResult>("/api/recommendations", { query: levelQuery });
  levels.value[key] = result;
  levelQueries.value[key] = levelQuery;
  return result;
}

// Fetches level by level. Errors become state instead of being thrown
async function load(q: NonNullable<typeof query.value>): Promise<Loaded> {
  const trail: Trail = [];
  const none = { notFound: null, unresolved: null, failed: false, rateLimited: false };
  try {
    const seed = q.seeds.find((s) => !s.mbid);
    if (seed) {
      const matches = await api<Suggestion[]>("/api/artists/search", { query: { q: seed.name } });
      return { ...none, trail, unresolved: { seed, matches } };
    }
    for (let depth = 0; depth <= q.explore.length; depth++) {
      const path = q.explore.slice(0, depth);
      const result = await fetchLevel(q.seeds, path, trail, q.popularity);
      // A shared link whose level has nothing new anymore: stop at the level above
      if (depth > 0 && !result.recommendations.length) break;
      trail.push({ artist: path.at(-1) ?? null, result, index: 0 });
    }
    return { ...none, trail };
  } catch (err) {
    const error = err as { statusCode?: number; data?: { data?: SeedNotFoundData } };
    if (error.statusCode === 404 && error.data?.data) return { ...none, trail: [], notFound: error.data.data };
    return { ...none, trail, failed: true, rateLimited: error.statusCode === 429 };
  }
}

// lazy: navigate immediately and show the turntable while loading. Reruns when the URL changes
const { data, status, refresh } = useAsyncData(
  "recommendations",
  () => (query.value ? load(query.value) : Promise.resolve(null)),
  { watch: [query], lazy: true },
);

const trail = computed(() => data.value?.trail ?? []);
const currentLevel = computed(() => trail.value.at(-1));
const currentKey = computed(() =>
  query.value
    ? levelKey(query.value.seeds, query.value.explore.slice(0, trail.value.length - 1), currentLevel.value?.result.popularity ?? query.value.popularity)
    : "",
);
const loadingFirst = computed(() => status.value === "pending" && !data.value);
// A new slider setting is being fetched while the previous list stays on screen
const resorting = computed(() => status.value === "pending" && Boolean(data.value));

// replace, not push: Back keeps meaning "up a level", and the picker itself undoes a setting
function setPopularity(popularity: Popularity) {
  const q = query.value;
  if (q) void router.replace(recommendationsLocation(q.seeds, q.explore, popularity));
}

// Coming from home, hold the turntable even if data is instant, so it doesn't flash past like an
// afterimage. Direct visits (reload, shared link) show results right away
const NEEDLE_DROP_MS = 1100;
const needleDrop = useState("needle-drop", () => false);
// Read in setup, not onMounted: the first render must already be right
const fromHome = import.meta.client && needleDrop.value;
const holding = ref(fromHome);
// A turntable that morphed in from home skips its own entrance animation
const morphed = fromHome && "startViewTransition" in document;
onMounted(() => {
  if (!fromHome) return;
  needleDrop.value = false;
  setTimeout(() => (holding.value = false), NEEDLE_DROP_MS);
});
const showTurntable = computed(() => loadingFirst.value || holding.value);

// Slide in from the right when exploring (1), from the left when going back (-1)
const direction = ref(1);
watch(
  () => query.value?.explore.length ?? 0,
  (depth, previous) => (direction.value = depth >= previous ? 1 : -1),
);

const exploring = ref(false);
const exploreMessage = ref("");
watch(currentKey, () => (exploreMessage.value = ""));

// Fetch the next level first and only change the URL if it has new artists
async function explore(card: CrateCard) {
  const q = query.value;
  if (!q || !card.mbid || !canExplore(trail.value) || exploring.value) return;
  exploring.value = true;
  exploreMessage.value = "";
  const path = [...q.explore.slice(0, trail.value.length - 1), { name: card.artist, mbid: card.mbid }];
  try {
    const result = await fetchLevel(q.seeds, path, trail.value, q.popularity);
    if (!result.recommendations.length) {
      exploreMessage.value = "No new artists here — try another record";
      return;
    }
    direction.value = 1;
    await nextTick();
    await router.push(recommendationsLocation(q.seeds, path, q.popularity));
  } catch (err) {
    exploreMessage.value =
      (err as { statusCode?: number }).statusCode === 429
        ? "Too many requests — try again in a minute"
        : "Couldn't load more artists — try again in a moment";
  } finally {
    exploring.value = false;
  }
}

function onIndexChange(index: number) {
  viewing.value[currentKey.value] = index;
  exploreMessage.value = "";
  // Previews are fetched only near the record on screen; moving on brings the next ones in reach
  if (currentLevel.value) void previews.load(currentLevel.value.result.recommendations, index);
}

// The list comes back before uncached previews; fetch those in the browser and merge them in
const previews = useCardPreviews();

// LLM-written reasons per level, streamed once the records are on screen, the record on screen
// first: each reason shows as it arrives. A stream that fails or takes too long leaves the records
// it didn't reach with a retry, which asks again only for those (the server keeps the rest)
const reasons = useState<Record<string, LevelReasons>>("recommendation-reasons", () => ({}));
const streaming = new Set<string>();
// Stopped when the visitor leaves the page; reasons already saved on the server stay
const leaving = new AbortController();
onBeforeUnmount(() => leaving.abort());

async function loadReasons(key: string, first?: string) {
  const status = reasons.value[key]?.status;
  if (streaming.has(key) || (status && status !== "failed" && status !== "timeout")) return;
  const levelQuery = levelQueries.value[key];
  // Shouldn't happen, but never leave "Finding the words…" up for good
  if (!levelQuery) {
    reasons.value[key] = { byArtist: {}, status: "done" };
    return;
  }
  streaming.add(key);
  // A retry keeps the reasons already shown
  const level: LevelReasons = { byArtist: { ...reasons.value[key]?.byArtist }, status: "streaming" };
  reasons.value[key] = level;
  const set = (change: Partial<LevelReasons>) => (reasons.value[key] = { ...reasons.value[key]!, ...change });
  try {
    const body = await api<ReadableStream<Uint8Array>>("/api/reasons", {
      query: { ...levelQuery, ...(first ? { first } : {}) },
      responseType: "stream",
      signal: leaving.signal,
    });
    await readSse(body, ({ event, data }) => {
      const payload = JSON.parse(data);
      // By MBID: two records can share a name
      if (event === "reason") set({ byArtist: { ...reasons.value[key]!.byArtist, [payload.mbid]: payload.reason } });
      else if (event === "done") set({ status: "done" });
      else if (event === "stopped") set({ status: payload.why });
    });
    // The connection closed without saying how it ended
    if (reasons.value[key]!.status === "streaming") set({ status: "failed" });
  } catch {
    if (!leaving.signal.aborted) set({ status: "failed" });
  } finally {
    streaming.delete(key);
  }
}

const cards = computed<CrateCard[]>(() => {
  if (!currentLevel.value) return [];
  const level = reasons.value[currentKey.value];
  return withPreviews(currentLevel.value.result.recommendations, previews.loaded.value).map((card) => ({
    ...card,
    reasonState: reasonStateFor(level, cardId(card)),
  }));
});
const currentArtist = () => currentLevel.value?.result.recommendations[viewing.value[currentKey.value] ?? 0]?.mbid;
onMounted(() => {
  watch(
    () => currentLevel.value?.result,
    (result) => {
      if (!result) return;
      // Reasons wait for the first missing preview: two requests arriving together right after a
      // deploy can make Vercel start a new instance (about 2 s), and the record on screen comes first
      const key = currentKey.value;
      void previews.load(result.recommendations, viewing.value[key] ?? 0, () => void loadReasons(key, currentArtist()));
    },
    { immediate: true },
  );
});

// The visitor said which artist a name meant
function chooseArtist(seed: ArtistRef, picked: Suggestion) {
  focusNextHeading = true;
  const choice = { name: picked.name, mbid: picked.mbid };
  const seeds = query.value?.seeds.map((s) => (s === seed ? choice : s)) ?? [choice];
  void router.replace(recommendationsLocation(seeds, [], query.value?.popularity));
}

function removeSeed(seed: ArtistRef) {
  focusNextHeading = true;
  const seeds = query.value?.seeds.filter((s) => s !== seed) ?? [];
  void router.replace(seeds.length ? recommendationsLocation(seeds, [], query.value?.popularity) : homeLocation([]));
}

// A 404 names the seed by MBID; show the name the visitor knows
const missingSeed = computed(() => query.value?.seeds.find((s) => s.mbid === data.value?.notFound?.seed) ?? null);

// Home › Tame Impala + Kokoroko › Pond › GUM
const crumbs = computed(() => {
  const q = query.value;
  if (!q) return [];
  return [
    { label: seedsLabel(q.seeds), to: recommendationsLocation(q.seeds, [], q.popularity) },
    ...trail.value.slice(1).map((level, i) => ({
      label: level.artist!.name,
      to: recommendationsLocation(q.seeds, q.explore.slice(0, i + 1), q.popularity),
    })),
  ];
});

// Move focus to the heading on level change so screen reader users know the content changed.
// Not when only the slider setting changed: that would pull focus out of the picker mid-choice
const heading = ref<HTMLElement | null>(null);
const placeKey = computed(() => JSON.stringify([query.value?.seeds, query.value?.explore.slice(0, trail.value.length - 1)]));
watch(placeKey, async () => {
  await nextTick();
  heading.value?.focus({ preventScroll: true });
});

// Choosing or removing an artist on a panel replaces the panel, button and all, and the next view
// only renders once its data arrives, after placeKey has changed. So wait for a different heading
// (each panel's h1 shares the ref), or focus falls to the page body (phase 5 review A1)
let focusNextHeading = false;
watch(heading, (el, previous) => {
  if (!focusNextHeading || !el || el === previous) return;
  focusNextHeading = false;
  el.focus({ preventScroll: true });
});

const collection = useCollectionStore();
onMounted(() => void collection.load());

useHead({ title: () => (currentLevel.value?.artist ? `More like ${currentLevel.value.artist.name} · Music Recs` : "Music Recs") });
useShareMeta(() => ({
  title: query.value ? `Records like ${seedsLabel(query.value.seeds)}` : "Music Recs",
  description: "Ten records to flip through and preview, with a way to dig deeper from any of them.",
}));
</script>

<template>
  <div class="flex h-dvh flex-col">
    <!-- One screen tall: everything has a fixed height except the covers, which take the rest -->
    <!-- Phones: the breadcrumb takes the whole width and "Fit your taste?" sits under it on the
         right, so the two don't run into each other. Wider: one row -->
    <header
      class="mx-auto flex w-full max-w-7xl shrink-0 flex-col gap-1 px-4 pt-4 sm:flex-row sm:items-baseline sm:gap-4 sm:px-8 sm:pt-6"
    >
      <!-- One row with every level: names that don't fit end in "…" (a fade would need a gradient).
           Earlier levels give up their room first, so the current one stays readable -->
      <nav aria-label="Breadcrumb" class="min-w-0 sm:flex-1">
        <ol class="flex items-baseline gap-2 text-base whitespace-nowrap">
          <li class="flex shrink-0 items-baseline gap-2">
            <NuxtLink :to="homeLocation(query?.seeds ?? [])" class="font-bold underline underline-offset-4">Home</NuxtLink>
          </li>
          <li
            v-for="(crumb, i) in crumbs"
            :key="i"
            class="flex min-w-0 items-baseline gap-2"
            :class="{ 'shrink-0 max-w-[60%]': i === crumbs.length - 1 }"
          >
            <span aria-hidden="true" class="shrink-0">›</span>
            <!-- The router ignores the query when marking a link exact-active, so without this every
                 level's link to its parent would also claim to be the current page -->
            <NuxtLink
              v-if="i < crumbs.length - 1"
              :to="crumb.to"
              :aria-current="undefined"
              class="min-w-0 truncate font-bold underline underline-offset-4"
            >
              {{ crumb.label }}
            </NuxtLink>
            <span v-else aria-current="page" class="min-w-0 truncate font-bold">{{ crumb.label }}</span>
          </li>
        </ol>
      </nav>
      <!-- One row of links, so phones keep a single line under the breadcrumb -->
      <div class="flex shrink-0 items-baseline gap-4 self-end whitespace-nowrap sm:self-auto">
        <!-- Always tests the original seeds' recommendations, whichever level is showing -->
        <NuxtLink
          v-if="query"
          :to="tasteCheckLocation(query.seeds, query.popularity)"
          class="font-bold underline underline-offset-4"
        >
          Fit your taste? →
        </NuxtLink>
        <!-- Next to where records are saved, so the count visibly goes up on Save -->
        <NuxtLink to="/collection" class="font-bold underline underline-offset-4 tabular-nums">
          Saved ({{ collection.count }}) →
        </NuxtLink>
      </div>
    </header>

    <main class="mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col overflow-x-clip px-4 pt-4 pb-4 sm:px-8 sm:pt-6 sm:pb-6">
      <section v-if="!query" class="max-w-2xl">
        <h1 class="font-wide text-4xl font-black sm:text-5xl">Pick an artist first</h1>
        <p class="mt-3 text-lg">Choose 1–3 artists you love, then come back for recommendations.</p>
        <NuxtLink to="/" class="mt-6 inline-block border-3 border-ink bg-teal px-5 py-2.5 font-wide text-lg font-black">
          Back to home
        </NuxtLink>
      </section>

      <div v-else-if="showTurntable" role="status" class="flex flex-1 items-center justify-center py-10">
        <span class="sr-only">Finding recommendations…</span>
        <!-- Same view-transition-name as the home turntable -->
        <div class="size-[min(70vw,22rem)] [view-transition-name:turntable]">
          <SunTurntable :record-delay="0.1" :entrance="!morphed" />
        </div>
      </div>

      <!-- A name without an MBID (an old link, or a By vibe pick): which artist did it mean? -->
      <section v-else-if="data?.unresolved" class="max-w-2xl border-3 border-ink bg-paper p-6 text-ink" role="alert">
        <template v-if="data.unresolved.matches.length">
          <h1 ref="heading" tabindex="-1" class="font-wide text-2xl font-black focus:outline-none">Which "{{ data.unresolved.seed.name }}"?</h1>
          <p class="mt-2 text-base">More than one artist could go by that name. Pick the one you meant.</p>
          <ul class="mt-4 flex flex-col gap-3">
            <li v-for="match in data.unresolved.matches" :key="match.mbid">
              <button
                type="button"
                class="w-full border-3 border-ink bg-teal px-4 py-2 text-left"
                @click="chooseArtist(data.unresolved.seed, match)"
              >
                <span class="block font-bold">{{ match.name }}</span>
                <span v-if="match.disambiguation" class="block text-sm">{{ match.disambiguation }}</span>
              </button>
            </li>
          </ul>
        </template>
        <template v-else>
          <h1 ref="heading" tabindex="-1" class="font-wide text-2xl font-black focus:outline-none">Can&apos;t find "{{ data.unresolved.seed.name }}"</h1>
          <p class="mt-2 text-base">Try another spelling, or pick one of the suggestions as you type.</p>
        </template>
        <button type="button" class="mt-4 font-bold underline underline-offset-4" @click="removeSeed(data.unresolved.seed)">
          Remove "{{ data.unresolved.seed.name }}"
        </button>
      </section>

      <!-- An MBID MusicBrainz no longer knows (merged or deleted since the link was made) -->
      <section v-else-if="data?.notFound" class="max-w-2xl border-3 border-ink bg-paper p-6 text-ink" role="alert">
        <h1 ref="heading" tabindex="-1" class="font-wide text-2xl font-black focus:outline-none">Can&apos;t find "{{ missingSeed?.name ?? "this artist" }}"</h1>
        <p class="mt-2 text-base">MusicBrainz no longer lists this artist. Search for them again from the start.</p>
        <button v-if="missingSeed" type="button" class="mt-4 font-bold underline underline-offset-4" @click="removeSeed(missingSeed)">
          Remove "{{ missingSeed.name }}"
        </button>
      </section>

      <section v-else-if="data?.failed && !currentLevel" class="max-w-2xl border-3 border-ink bg-paper p-6 text-ink" role="alert">
        <template v-if="data.rateLimited">
          <h1 class="font-wide text-2xl font-black">Too many requests</h1>
          <p class="mt-2 text-base">Wait a minute, then try again.</p>
        </template>
        <template v-else>
          <h1 class="font-wide text-2xl font-black">Music data is unavailable</h1>
          <p class="mt-2 text-base">The data source may be busy. Try again in a moment.</p>
        </template>
        <button type="button" class="mt-4 border-3 border-ink bg-teal px-4 py-2 font-bold" @click="refresh()">Try again</button>
      </section>

      <!-- ListenBrainz has no similar artists yet for very new or very local artists -->
      <section
        v-else-if="currentLevel && !currentLevel.result.recommendations.length"
        class="max-w-2xl border-3 border-ink bg-paper p-6 text-ink"
        role="alert"
      >
        <h1 ref="heading" tabindex="-1" class="font-wide text-2xl font-black focus:outline-none">Not enough listening data yet</h1>
        <p class="mt-2 text-base">
          There are no similar artists for {{ seedsLabel(query?.seeds ?? []) }} yet. Try adding another artist you love.
        </p>
        <NuxtLink :to="homeLocation(query?.seeds ?? [])" class="mt-4 inline-block border-3 border-ink bg-teal px-4 py-2 font-bold">
          Back to your artists
        </NuxtLink>
      </section>

      <section v-else-if="currentLevel" :aria-busy="exploring || resorting" class="flex min-h-0 flex-1 flex-col">
        <!-- Centred over the centred records, with the picker under the heading as the list's own
             setting. A long artist name wraps to a second line rather than being cut -->
        <div class="flex shrink-0 flex-col items-center gap-2 text-center sm:gap-3 short-landscape:gap-1">
          <h1
            ref="heading"
            tabindex="-1"
            class="line-clamp-2 max-w-full font-wide text-[clamp(1.5rem,6.5vw,2.5rem)] leading-tight font-black text-balance focus:outline-none short-landscape:text-2xl"
          >
            {{ currentLevel.artist ? `More like ${currentLevel.artist.name}` : "Recommended for you" }}
          </h1>
          <PopularityPicker :model-value="query.popularity" :busy="resorting" @update:model-value="setPopularity" />
        </div>

        <!-- Side covers overflow and are clipped by main's overflow-x-clip. One crate per level (key).
             Dimmed while a new slider setting loads, since the old list stays up meanwhile -->
        <motion.div
          v-bind="fadeUp"
          :animate="{ opacity: resorting ? 0.5 : 1, y: 0 }"
          :transition="spring.smooth"
          data-testid="crate"
          class="mt-4 min-h-0 flex-1 sm:mt-6"
        >
          <AnimatePresence mode="wait" :initial="false">
            <motion.div
              :key="currentKey"
              class="h-full"
              :initial="{ opacity: 0, x: 48 * direction }"
              :animate="{ opacity: 1, x: 0 }"
              :exit="{ opacity: 0, x: -48 * direction }"
              :transition="spring.smooth"
            >
              <RecordCrate
                :index="viewing[currentKey] ?? 0"
                :cards="cards"
                :can-explore="canExplore(trail)"
                :exploring="exploring"
                :notice="exploreMessage"
                @update:index="onIndexChange"
                @explore="explore"
                @retry="(card) => previews.retry(card, currentLevel?.result.recommendations)"
                @retry-reasons="(card) => loadReasons(currentKey, card.mbid ?? undefined)"
              />
            </motion.div>
          </AnimatePresence>
        </motion.div>
      </section>
    </main>

  </div>
</template>
