/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEFAULT_API_URL?: string;
  readonly VITE_DEFAULT_REVERB_HOST?: string;
  readonly VITE_DEFAULT_REVERB_PORT?: string;
  readonly VITE_DEFAULT_REVERB_SCHEME?: string;
  readonly VITE_DEFAULT_REVERB_KEY?: string;
}

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<object, object, unknown>;
  export default component;
}
