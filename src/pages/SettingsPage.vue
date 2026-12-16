<script setup lang="ts">
import { getVersion } from "@tauri-apps/api/app";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { onMounted, ref } from "vue";
import ConnectionForm from "@/components/ConnectionForm.vue";
import FontSizeControl from "@/components/FontSizeControl.vue";
import TicketPreview from "@/components/TicketPreview.vue";
import { errorMessage, log } from "@/lib/log";
import { openLogDir, quitApp } from "@/lib/printing/native";
import { restartRealtime } from "@/lib/session";
import { checkForUpdate } from "@/lib/updater";
import { locale, t, type Locale } from "@/lib/i18n";
import { useAuthStore } from "@/stores/auth";
import { usePrintersStore } from "@/stores/printers";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore, type Theme } from "@/stores/ui";

const settings = useSettingsStore();
const ui = useUiStore();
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

/** اللغة والمظهر يُحفظان فوراً، بلا علاقة بزر حفظ التذكرة. */
async function changeUi(change: Promise<void>) {
  try {
    await change;
  } catch (e) {
    info.value = { ok: false, text: t("تعذّر حفظ الإعداد: {0}", errorMessage(e)) };
  }
}
const onLocale = (e: Event) => changeUi(ui.setLocale((e.target as HTMLSelectElement).value as Locale));
const onTheme = (e: Event) => changeUi(ui.setTheme((e.target as HTMLSelectElement).value as Theme));

async function toggleAutostart() {
  try {
    if (autostart.value) await enable();
    else await disable();
    log.info(`autostart ${autostart.value ? "enabled" : "disabled"}`);
  } catch (e) {
    autostart.value = !autostart.value;
    info.value = { ok: false, text: t("تعذّر تغيير إعداد التشغيل التلقائي: {0}", errorMessage(e)) };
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
  { key: "order", label: t("رقم الطلب"), min: 10, max: 120 },
  { key: "product", label: t("اسم المنتج"), min: 10, max: 60 },
  { key: "options", label: t("خيارات المنتج"), min: 10, max: 60 },
  { key: "numbers", label: t("الكمية والسعر"), min: 10, max: 60 },
  { key: "category", label: t("اسم الفئة"), min: 10, max: 70 },
  { key: "customer", label: t("اسم العميل"), min: 10, max: 70 },
  { key: "orderType", label: t("نوع الطلب"), min: 10, max: 70 },
  { key: "orderIcon", label: t("صورة نوع الطلب"), min: 30, max: 200 },
] as const;
</script>

<template>
  <section class="page">
    <h1 class="page-title">{{ t("الإعدادات") }}</h1>
    <div v-if="info" class="alert" :class="info.ok ? 'alert-success' : 'alert-danger'" role="status">{{ info.text }}</div>

    <div class="card card-pad block">
      <h2>{{ t("المظهر واللغة") }}</h2>
      <div class="row">
        <div class="field pick">
          <label for="ui-locale">{{ t("اللغة") }}</label>
          <select id="ui-locale" class="input" :value="locale" @change="onLocale">
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
        </div>
        <div class="field pick">
          <label for="ui-theme">{{ t("المظهر") }}</label>
          <select id="ui-theme" class="input" :value="ui.theme" @change="onTheme">
            <option value="light">{{ t("فاتح") }}</option>
            <option value="dark">{{ t("داكن") }}</option>
            <option value="system">{{ t("حسب النظام") }}</option>
          </select>
        </div>
      </div>
      <p class="muted">{{ t("تُحفظ مباشرة. لغة التذكرة المطبوعة لا تتغيّر.") }}</p>
    </div>

    <form class="card card-pad block" @submit.prevent="saveTicket">
      <h2>{{ t("التذكرة") }}</h2>
      <label class="check"><input v-model="settings.ticket.showOrderType" type="checkbox" /> {{ t("إظهار نوع الطلب (محلي / سفري / توصيل)") }}</label>
      <label class="check"><input v-model="settings.ticket.showPrice" type="checkbox" /> {{ t("إظهار عمود السعر") }}</label>
      <label class="check">
        <input v-model="settings.ticket.onCat" type="checkbox" />
        {{ t("تذكرة واحدة تجمع كل الفئات وتُرسل لكل الطابعات (بدل تذكرة لكل فئة)") }}
      </label>
      <label class="check">
        <input v-model="settings.ticket.forCurrentUserOnly" type="checkbox" />
        {{ t("المستخدم الحالي فقط (استقبال فواتير هذا الموظف دون غيره)") }}
      </label>

      <div class="field copy">
        <label for="copy-printer">{{ t("طابعة تستقبل نسخة من كل طلب (اختياري)") }}</label>
        <select id="copy-printer" v-model="settings.copyPrinterId" class="input">
          <option :value="null">{{ t("بدون") }}</option>
          <option v-for="p in printers.printers" :key="p.id" :value="p.id">{{ p.name }} ({{ p.ip }})</option>
        </select>
        <p class="muted">
          {{ t("الطابعة المختارة تطبع كل طلب يصل في تذكرة واحدة تجمع كل فئاته، بغض النظر عن ربطها بالفئات. بقية الطابعات تطبع تذاكر فئاتها كالمعتاد.") }}
        </p>
      </div>

      <div class="field copy">
        <label for="late-minutes">{{ t("الطلبات التي تصل متأخرة") }}</label>
        <select id="late-minutes" v-model.number="settings.lateMinutes" class="input">
          <option v-for="m in [15, 30, 60, 120]" :key="m" :value="m">{{ t("لا تطبعها تلقائياً إذا تأخرت {0} دقيقة أو أكثر", m) }}</option>
          <option :value="0">{{ t("اطبعها دائماً") }}</option>
        </select>
        <p class="muted">{{ t("مثل طلبات حفظها الكاشير بلا إنترنت ثم زامنها لاحقاً. تبقى في السجل بحالة «متأخرة» وتطبعها بضغطة.") }}</p>
      </div>

      <div class="field copy">
        <label for="order-digits">{{ t("رقم الطلب المطبوع") }}</label>
        <select id="order-digits" v-model.number="settings.ticket.orderDigits" class="input">
          <option :value="0">{{ t("الرقم كاملاً") }}</option>
          <option v-for="n in 10" :key="n" :value="n">{{ n === 1 ? t("آخر رقم فقط") : n === 2 ? t("آخر رقمين فقط") : t("آخر {0} أرقام فقط", n) }}</option>
        </select>
        <p class="muted">{{ t("للتذكرة المطبوعة فقط؛ مفيد عندما يكون رقم الطلب طويلاً.") }}</p>
      </div>

      <h3>{{ t("أحجام الخطوط والصورة") }}</h3>
      <div class="sizes">
        <FontSizeControl
          v-for="s in sizes"
          :id="`fs-${s.key}`"
          :key="s.key"
          v-model="settings.ticket.fontSizes[s.key]"
          :label="s.label"
          :min="s.min"
          :max="s.max"
        />
      </div>
      <div class="row">
        <button class="btn btn-ghost" type="button" @click="settings.resetFontSizes()">{{ t("الأحجام الافتراضية") }}</button>
      </div>

      <h3>{{ t("المعاينة وطريقة تحويل الصورة") }}</h3>
      <TicketPreview />

      <div class="row">
        <button class="btn" type="submit">{{ t("حفظ") }}</button>
        <span v-if="saved" class="muted">{{ t("تم الحفظ ✓") }}</span>
      </div>
    </form>

    <div class="card card-pad block">
      <h2>{{ t("التشغيل") }}</h2>
      <label class="check"><input v-model="autostart" type="checkbox" @change="toggleAutostart" /> {{ t("تشغيل التطبيق تلقائياً مع ويندوز") }}</label>
      <p class="muted">{{ t("زر الإغلاق يخفي النافذة فقط ويبقى التطبيق يستقبل ويطبع من أيقونته بجانب الساعة.") }}</p>
      <div class="row">
        <button class="btn btn-ghost" type="button" @click="openLogs">{{ t("فتح مجلد السجلات") }}</button>
        <button class="btn btn-ghost" type="button" :disabled="checking" @click="update">
          {{ checking ? t("جارٍ التحقق…") : t("التحقق من التحديثات") }}
        </button>
        <button class="btn btn-danger" type="button" @click="quitApp">{{ t("إغلاق التطبيق نهائياً") }}</button>
      </div>
    </div>

    <div class="card card-pad block">
      <h2>{{ t("الحساب") }}</h2>
      <dl class="meta">
        <div><dt>{{ t("المستخدم") }}</dt><dd>{{ auth.session?.user.name }} <span class="ltr muted">{{ auth.session?.user.email }}</span></dd></div>
        <div><dt>{{ t("الفرع") }}</dt><dd>{{ auth.storeName || "—" }}</dd></div>
        <div>
          <dt>{{ t("المعرّفات") }}</dt>
          <dd class="ltr">site {{ auth.session?.siteId }} · store {{ auth.session?.storeId }} · employee {{ auth.session?.employeeId }}</dd>
        </div>
      </dl>
    </div>

    <div v-if="showAdvanced" class="card card-pad block">
      <h2>{{ t("إعدادات متقدمة — الاتصال") }}</h2>
      <p class="muted">{{ t("تغيير هذه القيم يعيد الاتصال اللحظي. تغيير رابط الـ API يسري من الدخول التالي.") }}</p>
      <ConnectionForm />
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

.pick {
  width: 220px;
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
  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
  gap: 10px 28px;
}

.version {
  font-size: 13px;
  text-align: center;
  cursor: default;
}
</style>
