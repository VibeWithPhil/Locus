<script setup lang="ts">
import { ref, computed } from "vue";
import { t } from "../../i18n";
import { CHAT_MODES, type ChatMode } from "../../types";

const props = defineProps<{
  modelValue: ChatMode;
}>();
const emit = defineEmits<{
  "update:modelValue": [value: ChatMode];
}>();

const open = ref(false);

const current = computed(
  () => CHAT_MODES.find((m) => m.id === props.modelValue) ?? CHAT_MODES[2],
);

function pick(mode: ChatMode) {
  open.value = false;
  if (mode !== props.modelValue) emit("update:modelValue", mode);
}
</script>

<template>
  <div class="mode-pill" :class="{ open }">
    <button
      class="mode-trigger"
      :style="{ borderLeftColor: current.color }"
      type="button"
      :aria-haspopup="true"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="mode-label">{{ t(current.labelKey) }}</span>
      <svg class="chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M2 3l3 4 3-4" fill="none" stroke="currentColor" stroke-width="1.5" />
      </svg>
    </button>
    <ul v-if="open" class="mode-menu" role="menu">
      <li
        v-for="m in CHAT_MODES"
        :key="m.id"
        class="mode-option"
        :class="{ active: m.id === modelValue }"
        :style="{ borderLeftColor: m.color }"
        role="menuitem"
        @click="pick(m.id)"
      >
        <span class="mode-option-label">{{ t(m.labelKey) }}</span>
        <span class="mode-option-desc">{{ t(m.descriptionKey) }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.mode-pill { position: relative; display: inline-block; }
.mode-trigger {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid var(--border-color);
  border-left-width: 2px;
  border-radius: 6px;
  background: var(--surface-elevated);
  color: var(--text-color);
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.mode-trigger:hover { background: var(--hover-bg); }
.mode-menu {
  position: absolute; bottom: calc(100% + 4px); left: 0;
  min-width: 280px; max-width: 360px;
  background: var(--surface-elevated);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.18);
  list-style: none; margin: 0; padding: 4px;
  z-index: 50;
}
.mode-option {
  display: flex; flex-direction: column; gap: 2px;
  padding: 8px 10px;
  border-left: 2px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}
.mode-option:hover, .mode-option.active { background: var(--hover-bg); }
.mode-option-label { font-size: 12px; font-weight: 600; color: var(--text-color); }
.mode-option-desc { font-size: 11px; color: var(--text-secondary); line-height: 1.4; }
.chevron { color: var(--text-secondary); }
</style>
