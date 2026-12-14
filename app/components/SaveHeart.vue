<script setup lang="ts">
import { motion } from "motion-v";

// Save/Saved as a heart: outlined when not saved, filled coral when saved. It sits on a paper
// disc with an ink ring so it stays visible over any album cover. The label stays "Save …" and
// aria-pressed carries the state, as a toggle button should
defineProps<{ saved: boolean; label: string }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <motion.button
    data-testid="save"
    type="button"
    :aria-pressed="saved"
    :aria-label="`Save ${label}`"
    class="flex size-11 shrink-0 items-center justify-center rounded-full border-3 border-ink bg-paper text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink"
    :while-press="{ scale: 0.88 }"
    :transition="spring.snappy"
    @click="$emit('toggle')"
  >
    <!-- pointer-events-none: Chrome lets a motion.svg take focus on click and draws its own blue
         ring around it. The click goes to the button, whose ring shows for keyboards only -->
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      class="pointer-events-none size-6"
      :initial="false"
      :animate="{ scale: saved ? [1, 1.3, 1] : 1 }"
      :transition="{ duration: 0.3 }"
    >
      <path
        d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1z"
        stroke-width="2.5"
        stroke-linejoin="round"
        class="stroke-ink"
        :class="saved ? 'fill-coral' : 'fill-none'"
      />
    </motion.svg>
  </motion.button>
</template>
