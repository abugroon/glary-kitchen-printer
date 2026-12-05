<script setup lang="ts">
import { getVersion } from "@tauri-apps/api/app";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { onMounted, ref } from "vue";
import ConnectionForm from "@/components/ConnectionForm.vue";
import TicketPreview from "@/components/TicketPreview.vue";
import { errorMessage, log } from "@/lib/log";
import { openLogDir, quitApp } from "@/lib/printing/native";
import { restartRealtime } from "@/lib/session";
import { checkForUpdate } from "@/lib/updater";
import { useAuthStore } from "@/stores/auth";
import { usePrintersStore } from "@/stores/printers";
import { useSettingsStore } from "@/stores/settings";

const settings = useSettingsStore();
const auth = useAuthStore();
const printers = usePrintersStore();

const version = ref("");
const autostart = ref(false);
const saved = ref(false);
const info = ref<{ ok: boolean; text: string } | null>(null);
const checking = ref(false);

// القسم المتقدم مخفي: يظهر بالنقر على رقم الإصدار 5 مرات.
const showAdvanced = ref(false);
let clicks = 0;
function versionClick() {
  if (++clicks >= 5) {
    showAdvanced.value = !showAdvanced.value;
    clicks = 0;
  }
}

onMounted(async () => {
  version.value = await getVersion().catch(() => "");
  autostart.value = await isEnabled().catch(() => false);
  await printers.reload().catch(() => undefined);
});

async function saveTicket() {
  await settings.save();
  restartRealtime(); // خيار "المستخدم الحالي فقط" يغيّر القناة
  saved.value = true;
  setTimeout(() => (saved.value = false), 2500);
}

async function toggleAutostart() {
  try {
    if (autostart.value) await enable();
    else await disable();
    log.info(`autostart ${autostart.value ? "enabled" : "disabled"}`);
  } catch (e) {
    autostart.value = !autostart.value;
    info.value = { ok: false, text: `تعذّر تغيير إعداد التشغيل التلقائي: ${errorMessage(e)}` };
  }
}

async function openLogs() {
  try {
    await openLogDir();
  } catch (e) {
    info.value = { ok: false, text: errorMessage(e) };
  }
}

async function update() {
  checking.value = true;
  try {
    const res = await checkForUpdate();
    info.value = { ok: res.ok, text: res.message };
  } finally {
    checking.value = false;
  }
}

const sizes = [
  { key: "order", label: "رقم الطلب" },
  { key: "category", label: "اسم الفئة" },
  { key: "customer", label: "اسم العميل" },
  { key: "orderType", label: "نوع الطلب" },
  { key: "product", label: "اسم المنتج" },
] as const;
</script>

<template>
  <section class="page">
    <h1 class="page-title">الإعدادات</h1>
    <div v-if="info" class="alert" :class="info.ok ? 'alert-success' : 'alert-danger'" role="status">{{ info.text }}</div>

    <form class="card card-pad block" @submit.prevent="saveTicket">
      <h2>التذكرة</h2>
      <label class="check"><input v-model="settings.ticket.showOrderType" type="checkbox" /> إظهار نوع الطلب (محلي / سفري / توصيل)</label>
      <label class="check"><input v-model="settings.ticket.showPrice" type="checkbox" /> إظهار عمود السعر</label>
      <label class="check">
        <input v-model="settings.ticket.onCat" type="checkbox" />
        تذكرة واحدة تجمع كل الفئات وتُرسل لكل الطابعات (بدل تذكرة لكل فئة)
      </label>
      <label class="check">
        <input v-model="settings.ticket.forCurrentUserOnly" type="checkbox" />
        المستخدم الحالي فقط (استقبال فواتير هذا الموظف دون غيره)
      </label>

      <div class="field copy">
        <label for="copy-printer">طابعة تستقبل نسخة من كل طلب (اختياري)</label>
        <select id="copy-printer" v-model="settings.copyPrinterId" class="input">
          <option :value="null">بدون</option>
          <option v-for="p in printers.printers" :key="p.id" :value="p.id">{{ p.name }} ({{ p.ip }})</option>
        </select>
        <p class="muted">
          الطابعة المختارة تطبع كل طلب يصل في تذكرة واحدة تجمع كل فئاته، بغض النظر عن ربطها بالفئات.
          بقية الطابعات تطبع تذاكر فئاتها كالمعتاد.
        </p>
      </div>

      <h3>المعاينة وطريقة تحويل الصورة</h3>
      <TicketPreview />

      <div class="row">
        <button class="btn" type="submit">حفظ</button>
        <span v-if="saved" class="muted">تم الحفظ ✓</span>
      </div>
    </form>

    <div class="card card-pad block">
      <h2>التشغيل</h2>
      <label class="check"><input v-model="autostart" type="checkbox" @change="toggleAutostart" /> تشغيل التطبيق تلقائياً مع ويندوز</label>
      <p class="muted">زر الإغلاق يخفي النافذة فقط ويبقى التطبيق يستقبل ويطبع من أيقونته بجانب الساعة.</p>
      <div class="row">
        <button class="btn btn-ghost" type="button" @click="openLogs">فتح مجلد السجلات</button>
        <button class="btn btn-ghost" type="button" :disabled="checking" @click="update">
          {{ checking ? "جارٍ التحقق…" : "التحقق من التحديثات" }}
        </button>
        <button class="btn btn-danger" type="button" @click="quitApp">إغلاق التطبيق نهائياً</button>
      </div>
    </div>

    <div class="card card-pad block">
      <h2>الحساب</h2>
      <dl class="meta">
        <div><dt>المستخدم</dt><dd>{{ auth.session?.user.name }} <span class="ltr muted">{{ auth.session?.user.email }}</span></dd></div>
        <div><dt>الفرع</dt><dd>{{ auth.storeName || "—" }}</dd></div>
        <div>
          <dt>المعرّفات</dt>
          <dd class="ltr">site {{ auth.session?.siteId }} · store {{ auth.session?.storeId }} · employee {{ auth.session?.employeeId }}</dd>
        </div>
      </dl>
    </div>

    <div v-if="showAdvanced" class="card card-pad block">
      <h2>إعدادات متقدمة — الاتصال</h2>
      <p class="muted">تغيير هذه القيم يعيد الاتصال اللحظي. تغيير رابط الـ API يسري من الدخول التالي.</p>
      <ConnectionForm />

      <h2>إعدادات متقدمة — أحجام الخطوط (px على قالب 400px)</h2>
      <form class="sizes" @submit.prevent="saveTicket">
        <div v-for="s in sizes" :key="s.key" class="field">
          <label :for="`fs-${s.key}`">{{ s.label }}</label>
          <input :id="`fs-${s.key}`" v-model.number="settings.ticket.fontSizes[s.key]" class="input ltr" type="number" min="8" max="150" required />
        </div>
        <div class="row">
          <button class="btn" type="submit">حفظ</button>
          <button class="btn btn-ghost" type="button" @click="settings.resetFontSizes()">القيم الافتراضية</button>
        </div>
      </form>
    </div>

    <p class="version muted" @click="versionClick">Glary Printers <span class="ltr">v{{ version }}</span></p>
  </section>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 860px;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.block h2 {
  font-size: 17px;
}

.block h3 {
  margin-top: 8px;
  font-size: 15px;
}

.copy {
  max-width: 520px;
  margin-top: 6px;
}

.copy p {
  font-size: 13px;
}

.check {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.meta {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
}

.meta div {
  display: flex;
  gap: 12px;
}

.meta dt {
  width: 90px;
  color: var(--text-muted);
}

.meta dd {
  margin: 0;
}

.sizes {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 12px;
}

.sizes .row {
  grid-column: 1 / -1;
}

.version {
  font-size: 13px;
  text-align: center;
  cursor: default;
}
</style>
