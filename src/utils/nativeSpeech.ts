import { Capacitor, registerPlugin } from '@capacitor/core';
import { isAndroidApp } from './androidUpdater';

interface PluginListenerHandle {
  remove: () => Promise<void> | void;
}

export interface NativeMicPermissionResult {
  granted: boolean;
  status: 'granted' | 'prompt' | 'denied';
  canRequestAgain: boolean;
  recognitionAvailable: boolean;
}

interface NativeStartListeningResult {
  started: boolean;
  permissionDenied?: boolean;
  status?: 'granted' | 'prompt' | 'denied';
  canRequestAgain?: boolean;
  recognitionAvailable?: boolean;
  error?: string;
}

interface NativeVoicePluginInterface {
  checkMicrophonePermission: () => Promise<NativeMicPermissionResult>;
  requestMicrophonePermission: () => Promise<NativeMicPermissionResult>;
  openAppSettings: () => Promise<{ opened: boolean; error?: string }>;
  startListening: (options?: {
    lang?: string;
    partialResults?: boolean;
    continuous?: boolean;
  }) => Promise<NativeStartListeningResult>;
  stopListening: () => Promise<{ stopped: boolean }>;
  addListener: (
    eventName: 'voiceResult' | 'voicePartial' | 'voiceError' | 'voiceState',
    listenerFunc: (data: Record<string, unknown>) => void
  ) => Promise<PluginListenerHandle> | PluginListenerHandle;
}

const NativeVoiceBridge = registerPlugin<NativeVoicePluginInterface>('NativeVoice');

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface VoiceSessionError {
  code: string;
  message: string;
  canOpenSettings?: boolean;
}

export interface VoiceSessionCallbacks {
  lang?: string;
  interimResults?: boolean;
  continuous?: boolean;
  onInterim?: (transcript: string) => void;
  onFinal: (transcript: string) => void;
  onListeningChange: (listening: boolean) => void;
  onError: (err: VoiceSessionError) => void;
}

export interface VoiceSessionController {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  isActive: () => boolean;
}

function getNativeVoicePlugin(): NativeVoicePluginInterface | null {
  if (typeof window === 'undefined') return null;
  if (!Capacitor.isNativePlatform()) return null;
  if (!Capacitor.isPluginAvailable('NativeVoice')) return null;
  return NativeVoiceBridge;
}

function getWebSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function hasNativeAndroidVoice(): boolean {
  return Boolean(getNativeVoicePlugin());
}

export function isVoiceRecognitionSupported(): boolean {
  return Boolean(getNativeVoicePlugin() || getWebSpeechRecognitionCtor());
}

export async function checkAndroidMicPermission(): Promise<NativeMicPermissionResult | null> {
  const plugin = getNativeVoicePlugin();
  if (!plugin) return null;
  try {
    return await plugin.checkMicrophonePermission();
  } catch {
    return null;
  }
}

export async function requestAndroidMicPermission(): Promise<NativeMicPermissionResult | null> {
  const plugin = getNativeVoicePlugin();
  if (!plugin) return null;
  try {
    return await plugin.requestMicrophonePermission();
  } catch {
    return null;
  }
}

export async function openAndroidAppSettings(): Promise<boolean> {
  const plugin = getNativeVoicePlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.openAppSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export function createVoiceSession(
  callbacks: VoiceSessionCallbacks
): VoiceSessionController {
  let active = false;
  let webRecognition: SpeechRecognitionLike | null = null;
  let nativeHandles: PluginListenerHandle[] = [];

  const cleanupNativeListeners = async () => {
    const handles = nativeHandles;
    nativeHandles = [];
    for (const h of handles) {
      try {
        await h.remove();
      } catch {
        // Ignore cleanup errors
      }
    }
  };

  const stop = async () => {
    active = false;
    callbacks.onListeningChange(false);
    callbacks.onInterim?.('');

    if (webRecognition) {
      try {
        webRecognition.onend = null;
        webRecognition.stop();
      } catch {
        // Ignore stop errors
      }
      webRecognition = null;
    }

    const nativePlugin = getNativeVoicePlugin();
    if (nativePlugin) {
      await cleanupNativeListeners();
      try {
        await nativePlugin.stopListening();
      } catch {
        // Ignore stop errors
      }
    }
  };

  const start = async () => {
    await stop();

    const lang = callbacks.lang || 'en-US';
    const interimResults = callbacks.interimResults ?? true;
    const continuous = callbacks.continuous ?? true;

    const nativePlugin = getNativeVoicePlugin();
    if (nativePlugin) {
      try {
        const resultHandle = await nativePlugin.addListener('voiceResult', (data) => {
          if (!active) return;
          const transcript =
            typeof data?.transcript === 'string' ? data.transcript.trim() : '';
          callbacks.onInterim?.('');
          if (transcript) {
            callbacks.onFinal(transcript);
          }
        });
        nativeHandles.push(resultHandle);

        if (interimResults && callbacks.onInterim) {
          const partialHandle = await nativePlugin.addListener(
            'voicePartial',
            (data) => {
              if (!active) return;
              const transcript =
                typeof data?.transcript === 'string' ? data.transcript.trim() : '';
              if (transcript) {
                callbacks.onInterim?.(transcript);
              }
            }
          );
          nativeHandles.push(partialHandle);
        }

        const stateHandle = await nativePlugin.addListener('voiceState', (data) => {
          const listening = Boolean(data?.listening);
          if (!listening && !active) {
            callbacks.onListeningChange(false);
          }
        });
        nativeHandles.push(stateHandle);

        const errorHandle = await nativePlugin.addListener('voiceError', (data) => {
          const code = typeof data?.code === 'string' ? data.code : 'unknown';
          const message =
            typeof data?.message === 'string'
              ? data.message
              : `Voice recognition error: ${code}`;
          active = false;
          callbacks.onListeningChange(false);
          callbacks.onInterim?.('');
          void cleanupNativeListeners();
          callbacks.onError({
            code,
            message,
            canOpenSettings: code === 'not-allowed',
          });
        });
        nativeHandles.push(errorHandle);

        active = true;
        const startRes = await nativePlugin.startListening({
          lang,
          partialResults: interimResults,
          continuous,
        });

        if (!startRes?.started) {
          active = false;
          callbacks.onListeningChange(false);
          await cleanupNativeListeners();
          const denied = Boolean(startRes?.permissionDenied);
          callbacks.onError({
            code: denied ? 'not-allowed' : 'unavailable',
            message:
              startRes?.error ||
              (denied
                ? 'Microphone permission was denied. Open Android App Permissions and allow Microphone.'
                : 'Could not start Android voice recognition.'),
            canOpenSettings: denied,
          });
          return;
        }

        callbacks.onListeningChange(true);
        return;
      } catch (err) {
        active = false;
        callbacks.onListeningChange(false);
        await cleanupNativeListeners();
        callbacks.onError({
          code: 'native-bridge-error',
          message:
            err instanceof Error
              ? `Android voice error: ${err.message}`
              : 'Could not start Android voice recognition.',
          canOpenSettings: true,
        });
        return;
      }
    }

    // Web / Desktop browser fallback (or older Android APK without NativeVoice plugin)
    const Ctor = getWebSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError({
        code: 'unsupported',
        message: isAndroidApp()
          ? 'This Android app version does not include native Android speech support. Update to the latest APK release or use the command box below.'
          : 'Web Speech API is not supported in this browser. Use Chrome/Edge for live voice input, or type commands below.',
      });
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          callbacks.onError({
            code: 'not-allowed',
            message: isAndroidApp()
              ? 'Microphone permission was denied. Please install the latest Android APK (which registers Microphone permission in Android Settings) or use the command box below.'
              : 'Microphone permission was denied. Allow Microphone access in your browser/site settings or use the command box below.',
          });
          return;
        }
      }
    }

    const recognition = new Ctor();
    recognition.continuous = continuous;
    recognition.interimResults = interimResults;
    recognition.lang = lang;

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript || '';
        if (res.isFinal) {
          callbacks.onInterim?.('');
          if (text.trim()) {
            callbacks.onFinal(text.trim());
          }
        } else {
          interim += text;
        }
      }
      if (interim) {
        callbacks.onInterim?.(interim);
      }
    };

    recognition.onerror = (event: { error: string }) => {
      if (event.error === 'not-allowed') {
        active = false;
        callbacks.onListeningChange(false);
        callbacks.onError({
          code: 'not-allowed',
          message: isAndroidApp()
            ? 'Microphone permission was denied. Update to the latest Android APK and allow Microphone in Android App Settings.'
            : 'Microphone permission was denied. Allow Microphone access in Settings or use the command box below.',
        });
      } else if (event.error === 'service-not-allowed') {
        active = false;
        callbacks.onListeningChange(false);
        callbacks.onError({
          code: 'service-not-allowed',
          message: isAndroidApp()
            ? 'Android WebView blocked browser speech recognition. Update to the latest Android APK which uses native Android Speech Recognition.'
            : 'Speech recognition service is blocked in this browser. Use Chrome or type commands below.',
        });
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        callbacks.onError({
          code: event.error,
          message: `Voice recognition error: ${event.error}`,
        });
      }
    };

    recognition.onend = () => {
      if (active) {
        try {
          recognition.start();
        } catch {
          active = false;
          callbacks.onListeningChange(false);
        }
      }
    };

    webRecognition = recognition;
    active = true;
    callbacks.onListeningChange(true);
    try {
      recognition.start();
    } catch {
      active = false;
      webRecognition = null;
      callbacks.onListeningChange(false);
      callbacks.onError({
        code: 'start-failed',
        message: 'Could not start microphone recognition.',
      });
    }
  };

  return {
    start,
    stop,
    isActive: () => active,
  };
}
