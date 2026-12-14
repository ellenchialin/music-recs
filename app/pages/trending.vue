<script setup lang="ts">
import type { Trending } from "~~/shared/types/collection";

// /trending: the 10 songs saved most of all time, linked from home only when there are some.
// The list is the same for everyone and cached at the CDN (s-maxage=60), so the browser fetches it
// rather than the server render: a render would skip the CDN and query Postgres on every visit.
// The collection loads too, so each heart shows whether this visitor saved the song

const collection = useCollectionStore();
onMounted(() => void collection.load());

const { data, error } = useFetch<Trending>("/api/trending", { server: false, retry: 0 });

const player = usePreviewPlayer();
onBeforeUnmount(() => player.stop());

const label = (song: { title: string; artist: string }) => `${song.title} by ${song.artist}`;

useHead({ title: "Top saves · Music Recs" });
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <header class="mx-auto w-full max-w-3xl shrink-0 px-4 pt-4 sm:px-8 sm:pt-6">
      <nav aria-label="Breadcrumb">
        <ol class="flex items-baseline gap-2 text-base whitespace-nowrap">
          <li class="shrink-0"><NuxtLink to="/" class="font-bold underline underline-offset-4">Home</NuxtLink></li>
          <li class="flex shrink-0 items-baseline gap-2">
            <span aria-hidden="true">›</span>
            <span aria-current="page" class="font-bold">Top saves</span>
          </li>
        </ol>
      </nav>
    </header>

    <main class="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-10 sm:px-8 sm:pt-6">
      <h1 class="font-wide text-[clamp(1.75rem,7vw,3rem)] leading-tight font-black">Top saves</h1>
      <p class="mt-1">The songs most listeners have saved. Each one by at least two.</p>
      <p aria-live="polite" class="mt-1 min-h-6 text-sm font-medium">
        <template v-if="collection.error?.kind === 'failed'">Couldn't save. Try again</template>
        <template v-else-if="collection.error?.kind === 'full'">Your collection is full. Remove a song to save another</template>
      </p>

      <p v-if="error" class="mt-3">Couldn't load the top saves.</p>
      <p v-else-if="data && data.songs.length === 0" class="mt-3">Nothing yet. A song shows here once two listeners save it.</p>
      <ol v-else-if="data" class="mt-3 flex flex-col gap-3">
        <li
          v-for="(song, i) in data.songs"
          :key="song.artistMbid"
          class="flex items-center gap-3 border-3 border-ink bg-paper p-2 sm:gap-4"
        >
          <span aria-hidden="true" class="w-6 shrink-0 text-center font-wide font-black tabular-nums">{{ i + 1 }}</span>
          <SongCover :song="song" />
          <div class="min-w-0 flex-1">
            <h2 class="truncate font-bold" :title="song.title">{{ song.title }}</h2>
            <p class="truncate text-sm" :title="song.artist">{{ song.artist }}</p>
            <p class="text-xs font-bold">{{ song.saves }} saves</p>
          </div>
          <SongPlayButton :url="song.previewUrl" :label="label(song)" />
          <SaveHeart :saved="collection.isSaved(song.artistMbid)" :label="label(song)" @toggle="collection.toggle(song.artistMbid)" />
        </li>
      </ol>
    </main>
  </div>
</template>
