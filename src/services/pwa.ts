import { registerSW } from 'virtual:pwa-register';

export function setupPwa(onNeedRefresh: () => void, onOfflineReady?: () => void) {
  return registerSW({
    immediate: true,
    onNeedRefresh,
    onOfflineReady
  });
}

