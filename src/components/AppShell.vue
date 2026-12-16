<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import logoUrl from "@/assets/img/glary-logo.png";
import { stopSession } from "@/lib/session";
import { t } from "@/lib/i18n";
import { useAuthStore } from "@/stores/auth";
import { useRealtimeStore } from "@/stores/realtime";

const auth = useAuthStore();
const rt = useRealtimeStore();
const router = useRouter();

const nav = [
  { to: "/", label: t("الرئيسية") },
  { to: "/printers", label: t("الطابعات") },
  { to: "/settings", label: t("الإعدادات") },
];

const link = computed(() => {
  if (rt.state === "connected") return { cls: "badge-success", text: t("متصل") };
  if (rt.state === "connecting") return { cls: "badge-warning", text: t("يعيد الاتصال") };
  return { cls: "badge-danger", text: t("منقطع") };
});

async function logout() {
  stopSession();
  await auth.logout();
  await router.replace({ name: "login" });
}
</script>

<template>
  <div class="shell">
    <aside class="side">
      <div class="brand">
        <img :src="logoUrl" alt="" />
        <span>Glary Printers</span>
      </div>
      <nav>
        <RouterLink v-for="item in nav" :key="item.to" :to="item.to" class="nav-link">
          {{ item.label }}
        </RouterLink>
      </nav>
      <div class="foot">
        <span class="badge" :class="link.cls">{{ link.text }}</span>
        <div class="who">
          <strong>{{ auth.session?.user.name || auth.session?.user.email }}</strong>
          <span v-if="auth.storeName" class="muted">{{ auth.storeName }}</span>
        </div>
        <button class="btn btn-ghost" type="button" @click="logout">{{ t("تسجيل الخروج") }}</button>
      </div>
    </aside>
    <main class="main">
      <slot />
    </main>
  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: 220px 1fr;
  height: 100%;
}

.side {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 20px 14px;
  background: var(--surface);
  border-inline-end: 1px solid var(--border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px;
  font-family: var(--font-num);
  font-weight: 700;
}

.brand img {
  height: 30px;
  width: auto;
}

nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nav-link {
  padding: 9px 12px;
  border-radius: var(--radius-sm);
  color: var(--text);
  text-decoration: none;
  font-weight: 500;
}

.nav-link:hover {
  background: var(--surface-2);
}

.nav-link.router-link-exact-active {
  background: var(--primary-soft);
  color: var(--primary);
}

.foot {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  margin-top: auto;
  padding: 0 4px;
}

.foot .btn {
  width: 100%;
}

.who {
  display: flex;
  flex-direction: column;
  font-size: 14px;
  overflow-wrap: anywhere;
}

.main {
  overflow: auto;
  padding: 28px 32px;
}
</style>
