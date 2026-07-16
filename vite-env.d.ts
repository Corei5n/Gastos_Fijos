/// <reference types="vite/client" />

type Args = Record<string, unknown>;

interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

declare module 'virtual:pwa-register' {
  export interface RegisterSWOptions {
    immediate?: boolean;
    onNeedRefresh?: () => void;
    onOfflineReady?: () => void;
  }

  export function registerSW(options?: RegisterSWOptions): () => Promise<void>;
}

