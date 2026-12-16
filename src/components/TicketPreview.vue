<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { PAPER_WIDTH_PX } from "@/config/defaults";
import { sampleEvent } from "@/config/sampleEvent";
import { errorMessage } from "@/lib/log";
import { monoToCanvas, toMonoBitmap, type BitmapMode } from "@/lib/ticket/bitmap";
import { renderCategoryTicket } from "@/lib/ticket/draw";
import { t } from "@/lib/i18n";
import { useSettingsStore } from "@/stores/settings";

/** معاينة التذكرة كما ستخرج من الطابعة (1-bit) بالطريقتين للمقارنة. */
const settings = useSettingsStore();
const paper = ref<58 | 80>(80);
const images = ref<Array<{ mode: BitmapMode; label: string; url: string }>>([]);
const error = ref("");
const event = sampleEvent(1);

async function render() {
  try {
    const canvas = await renderCategoryTicket({
      cats: event.cats,
      widthPx: PAPER_WIDTH_PX[paper.value],
      settings: settings.ticket,
      merged: settings.ticket.onCat,
    });
    images.value = (
      [
        { mode: "threshold", label: t("عتبة (Threshold)") },
        { mode: "dither", label: t("تنقيط (Dithering)") },
      ] as const
    ).map((m) => ({ ...m, url: monoToCanvas(toMonoBitmap(canvas, m.mode)).toDataURL("image/png") }));
    error.value = "";
  } catch (e) {
    error.value = errorMessage(e);
  }
}

onMounted(render);
watch([paper, () => settings.ticket], render, { deep: true });
</script>

<template>
  <div class="preview">
    <div class="bar">
      <label>{{ t("عرض الورق") }}
        <select v-model.number="paper" class="input">
          <option :value="80">80mm (576px)</option>
          <option :value="58">58mm (384px)</option>
        </select>
      </label>
      <span class="muted">{{ t("المعاينة بالحجم الفعلي للنقاط؛ اختر الطريقة الأوضح ثم اضغط حفظ.") }}</span>
    </div>
    <div v-if="error" class="alert alert-danger">{{ error }}</div>
    <div class="grid">
      <label v-for="img in images" :key="img.mode" class="opt" :class="{ on: settings.bitmapMode === img.mode }">
        <span><input v-model="settings.bitmapMode" type="radio" name="bitmap-mode" :value="img.mode" /> {{ img.label }}</span>
        <img :src="img.url" :alt="img.label" />
      </label>
    </div>
  </div>
</template>

<style scoped>
.preview {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.bar {
  display: flex;
  align-items: center;
  gap: 14px;
}

.bar label {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

.bar .input {
  width: 170px;
}

.grid {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.opt {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 2px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
  cursor: pointer;
}

.opt.on {
  border-color: var(--primary);
}

.opt img {
  width: 288px;
  height: auto;
  background: #fff;
  border: 1px solid var(--border);
  image-rendering: pixelated;
}
</style>
