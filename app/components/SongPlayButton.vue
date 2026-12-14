<script setup lang="ts">
import { motion } from "motion-v";

// The round play button for a song in a list, sharing the page's one player with the record crate.
// A song without a preview says so in its place
const props = defineProps<{ url: string | null; label: string }>();
const player = usePreviewPlayer();
const playing = computed(() => props.url !== null && player.playingUrl.value === props.url);
</script>

<template>
  <motion.button
    v-if="url"
    type="button"
    :aria-pressed="playing"
    :aria-label="`${playing ? 'Pause' : 'Play'} preview of ${label}`"
    class="flex size-11 shrink-0 items-center justify-center rounded-full border-3 border-ink bg-teal text-ink"
    :while-press="{ scale: 0.92 }"
    :transition="spring.snappy"
    @click="player.toggle(url)"
  >
    <!-- The play triangle is nudged right to look centered -->
    <svg aria-hidden="true" viewBox="0 0 12 12" class="size-4 fill-current" :class="playing ? '' : 'translate-x-px'">
      <path v-if="playing" d="M2 1h3v10H2zM7 1h3v10H7z" />
      <path v-else d="M2 1l9 5-9 5z" />
    </svg>
  </motion.button>
  <span v-else class="w-11 shrink-0 text-center text-xs leading-tight text-ink/70">No preview</span>
</template>
