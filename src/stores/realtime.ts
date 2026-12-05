import { defineStore } from "pinia";

export type LinkState = "connected" | "connecting" | "disconnected";

export const useRealtimeStore = defineStore("realtime", {
  state: () => ({
    state: "disconnected" as LinkState,
    /** آخر خطأ اتصال (مثل 4001). */
    error: "",
    channel: "",
    events: [] as string[],
    lastEventAt: null as Date | null,
    received: 0,
  }),
});
