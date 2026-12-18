/**
 * Drives the Whisper model through download, pause/resume and loading, from Wi-Fi state,
 * app state and the model store (decisions in modelPolicy). Mounted once in App, started
 * after the startup warmups so it never competes with the first reply.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { NetworkStateType, addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { debugLog } from '../../../utils/debug';
import { allModelsPresent } from './models';
import { loadWhisper } from './engine';
import { appActiveAfter, nextModelAction } from './modelPolicy';
import { useWhisperModelStore } from './whisperModelStore';

export function useWhisperModelLifecycle(start: boolean): void {
  useEffect(() => {
    if (!start) return;
    let onWifi = false;
    let appActive = AppState.currentState === 'active';
    let disposed = false;

    const evaluate = () => {
      if (disposed) return;
      const store = useWhisperModelStore.getState();
      const action = nextModelAction({
        filesPresent: allModelsPresent(),
        onWifi,
        appActive,
        userDeleted: store.userDeleted,
        status: store.status,
      });
      switch (action) {
        case 'load': {
          store.markLoading();
          const t0 = Date.now();
          loadWhisper()
            .then(() => {
              debugLog('Whisper', `model loaded in ${Date.now() - t0} ms`);
              useWhisperModelStore.getState().markReady();
            })
            .catch((e) => {
              const msg = e instanceof Error ? e.message : String(e);
              debugLog('Whisper', `model load failed: ${msg}`);
              useWhisperModelStore.getState().markFailed(msg);
            });
          break;
        }
        case 'download':
        case 'resume':
          debugLog('Whisper', `model ${action}`);
          void store.download();
          break;
        case 'pause':
          debugLog('Whisper', 'model download paused');
          void store.pause();
          break;
        case 'none':
          break;
      }
    };

    const isWifi = (type: NetworkStateType | undefined) => type === NetworkStateType.WIFI;
    getNetworkStateAsync()
      .then((s) => {
        onWifi = isWifi(s.type);
        evaluate();
      })
      .catch(() => evaluate());
    const netSub = addNetworkStateListener((s) => {
      const next = isWifi(s.type);
      if (next === onWifi) return;
      onWifi = next;
      evaluate();
    });
    const appSub = AppState.addEventListener('change', (state) => {
      const next = appActiveAfter(appActive, state);
      if (next === appActive) return;
      appActive = next;
      evaluate();
    });
    const storeUnsub = useWhisperModelStore.subscribe((s, prev) => {
      if (s.status !== prev.status || s.userDeleted !== prev.userDeleted) evaluate();
    });

    return () => {
      disposed = true;
      netSub.remove();
      appSub.remove();
      storeUnsub();
    };
  }, [start]);
}
