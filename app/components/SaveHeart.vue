<script setup lang="ts">
import { AnimatePresence, motion } from "motion-v";

// Save/Saved as a heart: outlined when not saved, filled coral when saved. It sits on a paper
// disc with an ink ring so it stays visible over any album cover. The label stays "Save …" and
// aria-pressed carries the state, as a toggle button should.
// With a full collection an unsaved heart is disabled, and why opens in a tip under it: on mouse
// hover, or on a tap, since phones have no hover. aria-disabled rather than disabled, which would
// take no hover, focus or tap at all. A saved heart stays enabled, so it can still be removed
const props = defineProps<{ saved: boolean; label: string; full?: boolean }>();
const emit = defineEmits<{ toggle: [] }>();

const blocked = computed(() => Boolean(props.full && !props.saved));
const tipOpen = ref(false);
const tipId = useId();
const reasonId = useId();
const area = useTemplateRef("area");
onClickOutside(area, () => (tipOpen.value = false));
watch(blocked, (now) => {
  if (!now) tipOpen.value = false;
});

// A mouse hovers before it clicks, so the first click on a tip the hover opened keeps it open:
// that click is someone asking why. Taps and the keyboard toggle it
let openedByHover = false;
function onClick() {
  if (!blocked.value) return emit("toggle");
  tipOpen.value = openedByHover || !tipOpen.value;
  openedByHover = false;
}
// A tap fires pointerenter just before its click, which would open the tip for the click to close
function onPointer(event: PointerEvent, open: boolean) {
  if (event.pointerType !== "mouse" || !blocked.value) return;
  tipOpen.value = open;
  openedByHover = open;
}
</script>

<template>
  <div
    ref="area"
    data-testid="save-area"
    class="relative"
    @pointerenter="onPointer($event, true)"
    @pointerleave="onPointer($event, false)"
  >
    <motion.button
      data-testid="save"
      type="button"
      :aria-pressed="saved"
      :aria-label="`Save ${label}`"
      :aria-disabled="blocked || undefined"
      :aria-describedby="blocked ? reasonId : undefined"
      :aria-expanded="blocked ? tipOpen : undefined"
      :aria-controls="blocked && tipOpen ? tipId : undefined"
      class="flex size-11 shrink-0 items-center justify-center rounded-full border-3 border-ink bg-paper text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink aria-disabled:cursor-not-allowed"
      :while-press="blocked ? undefined : { scale: 0.88 }"
      :transition="spring.snappy"
      @click="onClick"
      @keydown.escape="tipOpen = false"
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
          :class="[saved ? 'fill-coral' : 'fill-none', blocked ? 'stroke-ink/35' : 'stroke-ink']"
        />
      </motion.svg>
    </motion.button>
    <span v-if="blocked" :id="reasonId" class="sr-only">Your collection is full</span>

    <!-- Under the heart and aligned to its right edge, so it opens over the cover, not off screen.
         The space above it is padding, not margin: the mouse crosses it on the way to the link,
         and leaving the area there would close the tip. Not role="tooltip": it holds a link -->
    <AnimatePresence>
      <motion.div
        v-if="blocked && tipOpen"
        :id="tipId"
        data-testid="full-tip"
        class="absolute top-full right-0 z-30 pt-2"
        :initial="{ opacity: 0, y: -4 }"
        :animate="{ opacity: 1, y: 0 }"
        :exit="{ opacity: 0, y: -4 }"
        :transition="{ duration: 0.12 }"
      >
        <p class="w-max max-w-[min(15rem,calc(100vw-2rem))] border-3 border-ink bg-ink px-3 py-2 text-left text-sm font-medium text-paper">
          Your collection is full ·
          <NuxtLink to="/collection" class="font-bold underline underline-offset-4">See it</NuxtLink>
        </p>
      </motion.div>
    </AnimatePresence>
  </div>
</template>
