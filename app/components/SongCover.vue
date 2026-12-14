<script setup lang="ts">
// A small square cover for a song in a list. The artist's initial on plum shows until the image
// arrives, and stays if it fails, like the record crate's default cover
const props = defineProps<{ song: { artist: string; title: string; artworkUrl: string | null } }>();
const broken = ref(false);
</script>

<template>
  <div class="relative size-12 shrink-0 overflow-hidden bg-plum sm:size-14">
    <span aria-hidden="true" class="absolute inset-0 flex items-center justify-center font-wide text-xl font-black text-paper">
      {{ props.song.artist.charAt(0) }}
    </span>
    <img
      v-if="props.song.artworkUrl && !broken"
      :src="coverUrl(props.song.artworkUrl, 100, 'webp')"
      :alt="`Album cover for ${props.song.title} by ${props.song.artist}`"
      loading="lazy"
      class="absolute inset-0 size-full object-cover"
      @error="broken = true"
    >
  </div>
</template>
