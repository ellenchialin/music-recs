<script setup lang="ts">
import { AnimatePresence, motion } from "motion-v";
import type { SavedSong } from "~~/shared/types/collection";

// /collection: the visitor's saved songs. The list depends on the browser's cookie, so the store
// loads it after mount. What everyone saved most is its own page, /trending

const collection = useCollectionStore();
onMounted(() => void collection.load());

const player = usePreviewPlayer();
onBeforeUnmount(() => player.stop());

const label = (song: { title: string; artist: string }) => `${song.title} by ${song.artist}`;

// The Remove button goes with its row, so a keyboard visitor's focus would fall to <body> (review
// A1). After a removal, focus moves to the next song's Remove, else the previous one, else the
// heading, and the live region says what went. A failed removal keeps the row, and its focus
const status = ref("");
const heading = useTemplateRef("heading");
async function remove(song: SavedSong) {
  const index = collection.songs.findIndex((s) => s.artistMbid === song.artistMbid);
  const neighbour = collection.songs[index + 1] ?? collection.songs[index - 1];
  status.value = "";
  await collection.toggle(song.artistMbid);
  if (collection.isSaved(song.artistMbid)) return;
  status.value = `Removed ${label(song)}. ${collection.count} saved.`;
  await nextTick();
  const next = neighbour && document.querySelector<HTMLElement>(`[data-remove="${neighbour.artistMbid}"]`);
  (next ?? heading.value)?.focus();
}

useHead({ title: "Saved songs · Music Recs" });
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <header class="mx-auto w-full max-w-3xl shrink-0 px-4 pt-4 sm:px-8 sm:pt-6">
      <nav aria-label="Breadcrumb">
        <ol class="flex items-baseline gap-2 text-base whitespace-nowrap">
          <li class="shrink-0"><NuxtLink to="/" class="font-bold underline underline-offset-4">Home</NuxtLink></li>
          <li class="flex shrink-0 items-baseline gap-2">
            <span aria-hidden="true">›</span>
            <span aria-current="page" class="font-bold">Saved songs</span>
          </li>
        </ol>
      </nav>
    </header>

    <main class="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pt-4 pb-10 sm:px-8 sm:pt-6">
      <section data-testid="saved" aria-labelledby="saved-heading">
        <div class="flex items-baseline justify-between gap-4">
          <h1 id="saved-heading" ref="heading" tabindex="-1" class="focus:outline-none font-wide text-[clamp(1.75rem,7vw,3rem)] leading-tight font-black">Saved songs</h1>
          <p v-if="collection.loaded" class="shrink-0 text-sm font-bold tabular-nums">{{ collection.count }} of {{ collection.limit }}</p>
        </div>

        <p data-testid="saved-status" aria-live="polite" class="mt-1 min-h-6 text-sm font-medium">
          <template v-if="collection.error?.kind === 'failed'">Couldn't update your songs. Try again</template>
          <template v-else-if="collection.error?.kind === 'full'">Your collection is full. Remove a song to save another</template>
          <template v-else>{{ status }}</template>
        </p>

        <p v-if="collection.loadFailed" class="mt-2">
          Couldn't load your saved songs ·
          <button type="button" class="font-bold underline underline-offset-4" @click="collection.load()">Try again</button>
        </p>
        <p v-else-if="collection.loaded && collection.songs.length === 0" class="mt-2">
          Nothing saved yet. Press Save on a record you like ·
          <NuxtLink to="/" class="font-bold underline underline-offset-4">Find some</NuxtLink>
        </p>

        <ol v-else class="mt-2 flex flex-col gap-3">
          <AnimatePresence :initial="false">
            <motion.li
              v-for="song in collection.songs"
              :key="song.artistMbid"
              layout
              class="flex items-center gap-3 border-3 border-ink bg-paper p-2 sm:gap-4"
              :initial="fadeUp.initial"
              :animate="fadeUp.animate"
              :exit="{ opacity: 0, x: -16 }"
              :transition="spring.smooth"
            >
              <SongCover :song="song" />
              <div class="min-w-0 flex-1">
                <h2 class="truncate font-bold" :title="song.title">{{ song.title }}</h2>
                <p class="truncate text-sm" :title="song.artist">{{ song.artist }}</p>
              </div>
              <SongPlayButton :url="song.previewUrl" :label="label(song)" />
              <button
                type="button"
                :aria-label="`Remove ${label(song)}`"
                class="shrink-0 border-3 border-ink px-2 text-sm leading-5 font-bold"
                :data-remove="song.artistMbid"
                @click="remove(song)"
              >
                Remove
              </button>
            </motion.li>
          </AnimatePresence>
        </ol>
      </section>

    </main>
  </div>
</template>
