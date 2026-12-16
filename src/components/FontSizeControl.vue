<script setup lang="ts">
import { ref, watch } from "vue";
import { t } from "@/lib/i18n";

/** حجم خط: شريط سحب + خانة أرقام. لا تخرج قيمة خارج [min, max] أبداً. */
const props = defineProps<{ id: string; label: string; min: number; max: number }>();
const model = defineModel<number>({ required: true });

const text = ref(String(model.value));
watch(model, (v) => (text.value = String(v)));

/** أرقام فقط، مع قبول الأرقام العربية (٠-٩). */
function onText(e: Event) {
  const input = e.target as HTMLInputElement;
  const digits = input.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
  input.value = digits;
  text.value = digits;
  const n = Number(digits);
  // قيمة غير مكتملة (مثل "7" قبل "70") لا تُطبَّق حتى تدخل النطاق.
  if (digits && n >= props.min && n <= props.max) model.value = n;
}

function commit() {
  if (text.value) model.value = Math.min(props.max, Math.max(props.min, Number(text.value)));
  text.value = String(model.value);
}
</script>

<template>
  <div class="size">
    <label :for="id">{{ label }}</label>
    <input v-model.number="model" class="range" type="range" :min="min" :max="max" step="1" :aria-label="t('{0} — سحب', label)" />
    <input
      :id="id"
      :value="text"
      class="input ltr num"
      type="text"
      inputmode="numeric"
      maxlength="3"
      autocomplete="off"
      :title="t('من {0} إلى {1}', min, max)"
      @input="onText"
      @change="commit"
    />
  </div>
</template>

<style scoped>
.size {
  display: grid;
  grid-template-columns: 120px 1fr 68px;
  align-items: center;
  gap: 12px;
}

.size label {
  font-size: 14px;
  font-weight: 500;
}

.range {
  width: 100%;
  min-width: 0;
  accent-color: var(--primary);
  cursor: pointer;
}

.num {
  text-align: center;
}
</style>
