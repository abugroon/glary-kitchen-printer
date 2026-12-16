<script setup lang="ts">
import { ref } from "vue";
import { testReverb, type ReverbTestResult } from "@/lib/reverbTest";
import { restartRealtime } from "@/lib/session";
import { t } from "@/lib/i18n";
import { useSettingsStore } from "@/stores/settings";

/** إعدادات الاتصال المتقدمة: رابط الـ API وإعدادات Reverb. */
const settings = useSettingsStore();
const testing = ref(false);
const result = ref<ReverbTestResult | null>(null);
const saved = ref(false);

async function save() {
  await settings.save();
  restartRealtime();
  saved.value = true;
  setTimeout(() => (saved.value = false), 2500);
}

async function runTest() {
  testing.value = true;
  result.value = null;
  try {
    result.value = await testReverb(settings.connection);
  } finally {
    testing.value = false;
  }
}

function reset() {
  settings.resetConnection();
  result.value = null;
}
</script>

<template>
  <form class="conn" @submit.prevent="save">
    <div class="field">
      <label for="c-api">{{ t("رابط الـ API") }}</label>
      <input id="c-api" v-model.trim="settings.connection.apiUrl" class="input ltr" required placeholder="https://a.glary.sa/api" />
    </div>
    <div class="row">
      <div class="field grow">
        <label for="c-host">Reverb host</label>
        <input id="c-host" v-model.trim="settings.connection.reverbHost" class="input ltr" required />
      </div>
      <div class="field">
        <label for="c-port">{{ t("المنفذ") }}</label>
        <input id="c-port" v-model.number="settings.connection.reverbPort" class="input ltr" type="number" min="1" max="65535" required />
      </div>
      <div class="field">
        <label for="c-scheme">Scheme</label>
        <select id="c-scheme" v-model="settings.connection.reverbScheme" class="input ltr">
          <option value="https">https (wss)</option>
          <option value="http">http (ws)</option>
        </select>
      </div>
    </div>
    <div class="field">
      <label for="c-key">Reverb App Key</label>
      <input id="c-key" v-model.trim="settings.connection.reverbKey" class="input ltr" placeholder="REVERB_APP_KEY" />
    </div>

    <div v-if="result" class="alert" :class="result.ok ? 'alert-success' : 'alert-danger'">{{ result.message }}</div>

    <div class="actions">
      <button class="btn" type="submit">{{ t("حفظ") }}</button>
      <button class="btn btn-ghost" type="button" :disabled="testing" @click="runTest">
        {{ testing ? t("جارٍ الاختبار…") : t("اختبار اتصال Reverb") }}
      </button>
      <button class="btn btn-ghost" type="button" @click="reset">{{ t("القيم الافتراضية") }}</button>
      <span v-if="saved" class="muted">{{ t("تم الحفظ ✓") }}</span>
    </div>
  </form>
</template>

<style scoped>
.conn {
  display: flex;
  flex-direction: column;
  gap: 14px;
  text-align: start;
}

.row {
  display: flex;
  gap: 12px;
}

.grow {
  flex: 1;
}

.row .field:not(.grow) {
  width: 130px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
</style>
