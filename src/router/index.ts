import { createRouter, createWebHashHistory } from "vue-router";
import { useAuthStore } from "@/stores/auth";

declare module "vue-router" {
  interface RouteMeta {
    /** صفحة بلا الهيكل الجانبي (مثل الدخول). */
    bare?: boolean;
  }
}

export const router = createRouter({
  // hash history: لا يحتاج إعداد إعادة توجيه داخل WebView.
  history: createWebHashHistory(),
  routes: [
    { path: "/login", name: "login", component: () => import("@/pages/LoginPage.vue"), meta: { bare: true } },
    { path: "/", name: "home", component: () => import("@/pages/HomePage.vue") },
    { path: "/printers", name: "printers", component: () => import("@/pages/PrintersPage.vue") },
    { path: "/settings", name: "settings", component: () => import("@/pages/SettingsPage.vue") },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});

router.beforeEach((to) => {
  const auth = useAuthStore();
  if (to.name !== "login" && !auth.isLoggedIn) return { name: "login" };
  if (to.name === "login" && auth.isLoggedIn) return { name: "home" };
  return true;
});
