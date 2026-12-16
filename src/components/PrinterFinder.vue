<script setup lang="ts">
/**
 * البحث عن طابعة: في شبكات هذا الجهاز الحالية.
 * بلا <form> لأنه يُستخدم داخل نموذج إضافة الطابعة أيضاً.
 */
import { onMounted, reactive, ref } from "vue";
import { PRINTER_PORT } from "@/config/defaults";
import { errorMessage } from "@/lib/log";
import { localNetworks, scanPrinters, type LocalNetwork } from "@/lib/printing/native";
import { t } from "@/lib/i18n";
import { usePrintersStore } from "@/stores/printers";

defineProps<{ pickLabel: string }>();
const emit = defineEmits<{ pick: [ip: string] }>();

const store = usePrintersStore();
const isAdded = (ip: string) => store.printers.some((p) => p.ip === ip);

const networks = ref<LocalNetwork[]>([]);
const networksError = ref("");
const networksLoaded = ref(false);
/** عناوين الشبكات (base) المختارة للبحث. */
const selected = ref<string[]>([]);

async function loadNetworks() {
  try {
    networks.value = await localNetworks();
    selected.value = [...new Set(networks.value.map((n) => n.base))];
    networksError.value = "";
  } catch (e) {
    networksError.value = errorMessage(e);
  } finally {
    networksLoaded.value = true;
  }
}
onMounted(loadNetworks);

const scan = reactive({ running: false, error: "", scanned: [] as string[], found: [] as string[] });
async function runScan() {
  if (scan.running) return;
  const bases = [...selected.value];
  scan.error = "";
  scan.scanned = [];
  scan.found = [];
  if (!bases.length) {
    scan.error = t("اختر شبكة واحدة على الأقل.");
    return;
  }
  scan.running = true;
  try {
    const res = await scanPrinters(bases, PRINTER_PORT);
    scan.scanned = res.bases;
    scan.found = res.found;
  } catch (e) {
    scan.error = errorMessage(e);
  } finally {
    scan.running = false;
  }
}
</script>

<template>
  <div class="finder">
    <div class="title">
      <strong>{{ t("شبكات هذا الجهاز الحالية") }}</strong>
      <button class="link" type="button" @click="loadNetworks">{{ t("تحديث") }}</button>
    </div>
    <div v-if="networksError" class="alert alert-danger">{{ networksError }}</div>
    <p v-else-if="networksLoaded && !networks.length" class="muted">
      {{ t("الجهاز غير متصل بأي شبكة حالياً. وصّله بالشبكة ثم اضغط «تحديث».") }}
    </p>
    <label v-for="n in networks" :key="n.ip" class="net">
      <input v-model="selected" type="checkbox" :value="n.base" />
      <span class="name">{{ n.name }}</span>
      <span class="ltr">{{ n.base }}.x</span>
      <span class="muted">{{ t("هذا الجهاز:") }} <span class="ltr">{{ n.ip }}</span></span>
    </label>
    <div>
      <button class="btn" type="button" :disabled="scan.running" @click="runScan">
        {{ scan.running ? t("جارٍ البحث…") : t("ابحث في الشبكات المحددة") }}
      </button>
    </div>
    <div v-if="scan.error" class="alert alert-danger" role="alert">{{ scan.error }}</div>
    <p v-else-if="scan.scanned.length && !scan.found.length" class="muted" role="status">
      {{ t("لم يُعثر على طابعات في") }} <span class="ltr">{{ scan.scanned.map((b) => `${b}.x`).join(" , ") }}</span>{{ t(". تأكد أن الطابعات تعمل وعلى نفس الشبكة.") }}
    </p>
    <ul v-if="scan.found.length" class="found">
      <li v-for="ip in scan.found" :key="ip">
        <span class="ltr">{{ ip }}</span>
        <span v-if="isAdded(ip)" class="muted">{{ t("مضافة") }}</span>
        <button v-else class="btn btn-ghost" type="button" @click="emit('pick', ip)">{{ pickLabel }}</button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.finder {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.title {
  display: flex;
  align-items: center;
  gap: 12px;
}

.link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--primary);
  font-size: 14px;
  cursor: pointer;
}

.net {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.net .name {
  font-weight: 500;
}

.net .muted {
  margin-inline-start: auto;
  font-size: 13px;
}

.found {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.found li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
</style>
