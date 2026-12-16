<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import AppShell from "@/components/AppShell.vue";
import { locale } from "@/lib/i18n";

const route = useRoute();
const bare = computed(() => route.meta.bare === true);
</script>

<!-- key: تغيير اللغة يعيد بناء الواجهة، فتُترجم أيضاً النصوص المحسوبة مرة واحدة في setup. -->
<template>
  <RouterView v-if="bare" :key="`bare-${locale}`" />
  <AppShell v-else :key="locale">
    <RouterView />
  </AppShell>
</template>
