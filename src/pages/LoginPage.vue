<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import logoUrl from "@/assets/img/glary-logo.png";
import ConnectionForm from "@/components/ConnectionForm.vue";
import { errorMessage, log } from "@/lib/log";
import { startSession } from "@/lib/session";
import { useAuthStore } from "@/stores/auth";

const auth = useAuthStore();
const router = useRouter();

const email = ref("");
const password = ref("");
const loading = ref(false);
const error = ref("");

// الإعدادات المتقدمة مخفية: تظهر بالنقر على الشعار 5 مرات.
const showAdvanced = ref(false);
let clicks = 0;
function logoClick() {
  if (++clicks >= 5) {
    showAdvanced.value = !showAdvanced.value;
    clicks = 0;
  }
}

async function submit() {
  if (loading.value) return;
  loading.value = true;
  error.value = "";
  try {
    await auth.login(email.value.trim(), password.value);
    password.value = "";
    void startSession();
    await router.replace({ name: "home" });
  } catch (e) {
    error.value = errorMessage(e) || "تعذّر تسجيل الدخول.";
    log.warn(`login failed: ${error.value}`);
  } finally {
    // الزر لا يعلق أبداً، مهما كان الخطأ.
    loading.value = false;
  }
}
</script>

<template>
  <main class="login">
    <div class="card card-pad box">
      <img class="logo" :src="logoUrl" alt="Glary" @click="logoClick" />
      <h1 class="page-title">تسجيل الدخول</h1>
      <p class="muted">Glary Printers</p>

      <div v-if="auth.notice" class="alert alert-warning" role="status">{{ auth.notice }}</div>
      <div v-if="error" class="alert alert-danger" role="alert">{{ error }}</div>

      <form class="form" @submit.prevent="submit">
        <div class="field">
          <label for="l-email">البريد الإلكتروني</label>
          <input id="l-email" v-model="email" class="input ltr" type="email" autocomplete="username" required :disabled="loading" />
        </div>
        <div class="field">
          <label for="l-pass">كلمة المرور</label>
          <input id="l-pass" v-model="password" class="input ltr" type="password" autocomplete="current-password" required :disabled="loading" />
        </div>
        <button class="btn" type="submit" :disabled="loading">
          {{ loading ? "جارٍ الدخول…" : "دخول" }}
        </button>
      </form>
    </div>

    <div v-if="showAdvanced" class="card card-pad box adv">
      <h2>إعدادات الاتصال المتقدمة</h2>
      <ConnectionForm />
    </div>
  </main>
</template>

<style scoped>
.login {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  min-height: 100%;
  padding: 24px;
}

.box {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 400px;
  text-align: center;
}

.adv {
  width: 520px;
}

.adv h2 {
  font-size: 17px;
}

.logo {
  height: 54px;
  width: auto;
  align-self: center;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 6px;
  text-align: start;
}
</style>
