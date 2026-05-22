<script setup lang="ts">
import { t } from "../../i18n";

defineProps<{
  modelValue: boolean;
}>();
const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();
</script>

<template>
  <button
    class="bypass-pill"
    :class="{ on: modelValue }"
    type="button"
    :aria-pressed="modelValue"
    :title="t(modelValue ? 'chat.bypass.titleOn' : 'chat.bypass.titleOff')"
    @click="emit('update:modelValue', !modelValue)"
  >
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 0L1 9h5v7l7-9H8V0z" fill="currentColor" />
    </svg>
    <span class="bypass-label">{{ t("chat.bypass.label") }}</span>
    <span class="bypass-dot" :class="{ on: modelValue }" aria-hidden="true" />
  </button>
</template>

<style scoped>
.bypass-pill {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--surface-elevated);
  color: var(--text-secondary);
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.bypass-pill:hover { background: var(--hover-bg); }
.bypass-pill.on { color: var(--text-color); }
.bypass-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-disabled); }
.bypass-dot.on { background: var(--accent-success, #16a34a); }
</style>
