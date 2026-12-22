package com.magex.readings;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.Locale;

@CapacitorPlugin(
    name = "NativeVoice",
    permissions = {
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        )
    }
)
public class NativeVoicePlugin extends Plugin {

    private static final String PREFS_NAME = "geotech_native_voice_prefs";
    private static final String KEY_ASKED_MIC = "asked_mic_permission";

    // Android 12+ (API 31+) SpeechRecognizer error codes defined as constants for full SDK compatibility
    private static final int ERROR_TOO_MANY_REQUESTS_CODE = 10;
    private static final int ERROR_SERVER_DISCONNECTED_CODE = 11;
    private static final int ERROR_LANGUAGE_NOT_SUPPORTED_CODE = 12;
    private static final int ERROR_LANGUAGE_UNAVAILABLE_CODE = 13;
    private static final int MAX_TRANSIENT_RETRIES = 6;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer speechRecognizer;
    private boolean shouldContinue = false;
    private boolean partialResultsEnabled = true;
    private String activeLang = "en-US";
    private boolean triedFallbackLocale = false;
    private int sessionToken = 0;
    private int recognizerInstanceId = 0;
    private int consecutiveTransientErrors = 0;

    private boolean hasAudioPermission() {
        Context context = getContext();
        if (context == null) return false;
        return ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasAskedMicBefore() {
        Context context = getContext();
        if (context == null) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ASKED_MIC, false);
    }

    private void markAskedMicBefore() {
        Context context = getContext();
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_ASKED_MIC, true).apply();
    }

    private boolean canRequestPermissionAgain() {
        if (hasAudioPermission()) return true;
        if (!hasAskedMicBefore()) return true;
        Activity activity = getActivity();
        if (activity == null) return false;
        return ActivityCompat.shouldShowRequestPermissionRationale(
            activity,
            Manifest.permission.RECORD_AUDIO
        );
    }

    private boolean isSpeechRecognitionAvailable() {
        Context context = getContext();
        if (context == null) return false;
        try {
            return SpeechRecognizer.isRecognitionAvailable(context);
        } catch (Exception ignored) {
            return false;
        }
    }

    private JSObject buildPermissionPayload() {
        boolean granted = hasAudioPermission();
        boolean canRequestAgain = canRequestPermissionAgain();
        String status = granted ? "granted" : (canRequestAgain ? "prompt" : "denied");
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("status", status);
        ret.put("canRequestAgain", canRequestAgain);
        ret.put("recognitionAvailable", isSpeechRecognitionAvailable());
        return ret;
    }

    @PluginMethod
    public void checkMicrophonePermission(PluginCall call) {
        call.resolve(buildPermissionPayload());
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (hasAudioPermission()) {
            call.resolve(buildPermissionPayload());
            return;
        }
        markAskedMicBefore();
        requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        call.resolve(buildPermissionPayload());
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            call.resolve(ret);
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            Uri uri = Uri.fromParts("package", context.getPackageName(), null);
            intent.setData(uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (!hasAudioPermission()) {
            markAskedMicBefore();
            requestPermissionForAlias("microphone", call, "startListeningPermissionCallback");
            return;
        }
        beginListeningInternal(call);
    }

    @PermissionCallback
    private void startListeningPermissionCallback(PluginCall call) {
        if (!hasAudioPermission()) {
            boolean canRequestAgain = canRequestPermissionAgain();
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("permissionDenied", true);
            ret.put("status", canRequestAgain ? "prompt" : "denied");
            ret.put("canRequestAgain", canRequestAgain);
            ret.put(
                "error",
                canRequestAgain
                    ? "Microphone permission was denied. Tap Start Voice Input again and choose Allow."
                    : "Microphone permission is blocked in Android Settings. Tap Open Android App Permissions to enable Microphone."
            );
            call.resolve(ret);
            return;
        }
        beginListeningInternal(call);
    }

    private void beginListeningInternal(PluginCall call) {
        if (!isSpeechRecognitionAvailable()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("permissionDenied", false);
            ret.put("recognitionAvailable", false);
            ret.put(
                "error",
                "Android Speech Recognition service is not available on this device. Install or enable Google Speech Services in Android Settings."
            );
            call.resolve(ret);
            return;
        }

        String lang = call.getString("lang", Locale.getDefault().toLanguageTag());
        if (lang == null || lang.trim().isEmpty()) {
            lang = "en-US";
        }
        boolean partial = Boolean.TRUE.equals(call.getBoolean("partialResults", true));
        boolean continuous = Boolean.TRUE.equals(call.getBoolean("continuous", true));

        activeLang = lang;
        partialResultsEnabled = partial;
        shouldContinue = continuous;
        triedFallbackLocale = false;
        consecutiveTransientErrors = 0;

        final int token = ++sessionToken;
        mainHandler.removeCallbacksAndMessages(null);
        mainHandler.post(() -> {
            startRecognizerOnMainThread(token);
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("permissionDenied", false);
            ret.put("status", "granted");
            ret.put("recognitionAvailable", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        shouldContinue = false;
        sessionToken++;
        recognizerInstanceId++;
        mainHandler.removeCallbacksAndMessages(null);
        mainHandler.post(() -> {
            destroyRecognizerOnMainThread(true);
            notifyVoiceState(false);
            JSObject ret = new JSObject();
            ret.put("stopped", true);
            call.resolve(ret);
        });
    }

    private void startRecognizerOnMainThread(final int token) {
        if (token != sessionToken) return;
        Context context = getContext();
        if (context == null) return;

        destroyRecognizerOnMainThread(false);
        final int instanceId = ++recognizerInstanceId;

        try {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(context);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    if (token != sessionToken || instanceId != recognizerInstanceId) return;
                    consecutiveTransientErrors = 0;
                    notifyVoiceState(true);
                }

                @Override
                public void onBeginningOfSpeech() {
                    // No-op
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    // No-op
                }

                @Override
                public void onBufferReceived(byte[] buffer) {
                    // No-op
                }

                @Override
                public void onEndOfSpeech() {
                    // Wait for onResults or onError
                }

                @Override
                public void onError(int error) {
                    if (token != sessionToken || instanceId != recognizerInstanceId) return;

                    // Detach and tear down this instance immediately so no trailing callbacks leak
                    recognizerInstanceId++;
                    destroyRecognizerOnMainThread(false);

                    if (error == SpeechRecognizer.ERROR_NO_MATCH
                        || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        if (shouldContinue) {
                            scheduleRestart(token, 500L);
                        } else {
                            notifyVoiceState(false);
                        }
                        return;
                    }

                    if (error == ERROR_SERVER_DISCONNECTED_CODE
                        || error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY
                        || error == ERROR_TOO_MANY_REQUESTS_CODE
                        || error == SpeechRecognizer.ERROR_CLIENT) {
                        if (!shouldContinue) {
                            notifyVoiceState(false);
                            return;
                        }
                        consecutiveTransientErrors++;
                        if (consecutiveTransientErrors <= MAX_TRANSIENT_RETRIES) {
                            long baseDelay = (error == ERROR_TOO_MANY_REQUESTS_CODE) ? 1000L : 650L;
                            long backoffMs = Math.min(
                                3000L,
                                baseDelay + (consecutiveTransientErrors - 1L) * 400L
                            );
                            scheduleRestart(token, backoffMs);
                            return;
                        }
                    }

                    if (error == ERROR_LANGUAGE_NOT_SUPPORTED_CODE
                        || error == ERROR_LANGUAGE_UNAVAILABLE_CODE) {
                        if (shouldContinue && !triedFallbackLocale) {
                            triedFallbackLocale = true;
                            String deviceLang = Locale.getDefault().toLanguageTag();
                            if (deviceLang != null && !deviceLang.trim().isEmpty()
                                && !deviceLang.equalsIgnoreCase(activeLang)) {
                                activeLang = deviceLang;
                            } else {
                                activeLang = "en-US";
                            }
                            scheduleRestart(token, 700L);
                            return;
                        }
                    }

                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        shouldContinue = false;
                        notifyVoiceState(false);
                        notifyVoiceError(
                            "not-allowed",
                            "Microphone permission is required. Open Android App Permissions and allow Microphone."
                        );
                        return;
                    }

                    shouldContinue = false;
                    notifyVoiceState(false);

                    String code;
                    String message;
                    switch (error) {
                        case SpeechRecognizer.ERROR_AUDIO:
                            code = "audio-capture";
                            message = "Could not capture audio from the microphone. Check if another app is using it.";
                            break;
                        case SpeechRecognizer.ERROR_NETWORK:
                        case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                        case SpeechRecognizer.ERROR_SERVER:
                            code = "network";
                            message = "Speech recognition service could not connect. Check internet connection or download an offline English speech pack in Android Settings.";
                            break;
                        case ERROR_SERVER_DISCONNECTED_CODE:
                            code = "server-disconnected";
                            message = "Android Speech service disconnected repeatedly. Check internet connection or download an offline English speech pack in Android Settings, then tap Start Voice Input.";
                            break;
                        case ERROR_TOO_MANY_REQUESTS_CODE:
                            code = "too-many-requests";
                            message = "Android Speech service temporarily rate-limited voice recognition. Wait a moment and tap Start Voice Input.";
                            break;
                        default:
                            code = "recognition-error-" + error;
                            message = "Voice recognition stopped (Android error " + error + "). Tap Start Voice Input to retry.";
                            break;
                    }
                    notifyVoiceError(code, message);
                }

                @Override
                public void onResults(Bundle results) {
                    if (token != sessionToken || instanceId != recognizerInstanceId) return;
                    consecutiveTransientErrors = 0;

                    if (results != null) {
                        ArrayList<String> matches = results.getStringArrayList(
                            SpeechRecognizer.RESULTS_RECOGNITION
                        );
                        if (matches != null && !matches.isEmpty()) {
                            String best = matches.get(0);
                            if (best != null && !best.trim().isEmpty()) {
                                JSObject data = new JSObject();
                                data.put("transcript", best.trim());
                                notifyListeners("voiceResult", data);
                            }
                        }
                    }

                    // Tear down the completed recognizer immediately so Android 12+ cannot emit
                    // a trailing ERROR_SERVER_DISCONNECTED (11) while waiting to start the next listen.
                    recognizerInstanceId++;
                    destroyRecognizerOnMainThread(false);

                    if (shouldContinue) {
                        scheduleRestart(token, 700L);
                    } else {
                        notifyVoiceState(false);
                    }
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    if (token != sessionToken || instanceId != recognizerInstanceId || partialResults == null) return;
                    consecutiveTransientErrors = 0;
                    ArrayList<String> matches = partialResults.getStringArrayList(
                        SpeechRecognizer.RESULTS_RECOGNITION
                    );
                    if (matches != null && !matches.isEmpty()) {
                        String partial = matches.get(0);
                        if (partial != null && !partial.trim().isEmpty()) {
                            JSObject data = new JSObject();
                            data.put("transcript", partial.trim());
                            notifyListeners("voicePartial", data);
                        }
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {
                    // No-op
                }
            });

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(
                RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
            );
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, activeLang);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, activeLang);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.getPackageName());
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, partialResultsEnabled);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(
                RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS,
                2200L
            );
            intent.putExtra(
                RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS,
                1800L
            );

            speechRecognizer.startListening(intent);
            notifyVoiceState(true);
        } catch (Exception e) {
            shouldContinue = false;
            recognizerInstanceId++;
            destroyRecognizerOnMainThread(true);
            notifyVoiceState(false);
            notifyVoiceError(
                "start-failed",
                "Could not start Android voice recognition: " + e.getMessage()
            );
        }
    }

    private void scheduleRestart(final int token, long delayMs) {
        mainHandler.removeCallbacksAndMessages(null);
        mainHandler.postDelayed(() -> {
            if (token == sessionToken && shouldContinue && hasAudioPermission()) {
                startRecognizerOnMainThread(token);
            }
        }, delayMs);
    }

    private void destroyRecognizerOnMainThread(boolean shouldCancel) {
        SpeechRecognizer sr = speechRecognizer;
        speechRecognizer = null;
        if (sr != null) {
            try {
                sr.setRecognitionListener(null);
            } catch (Exception ignored) {
                // Ignore
            }
            if (shouldCancel) {
                try {
                    sr.cancel();
                } catch (Exception ignored) {
                    // Ignore
                }
            }
            try {
                sr.destroy();
            } catch (Exception ignored) {
                // Ignore
            }
        }
    }

    private void notifyVoiceState(boolean listening) {
        JSObject data = new JSObject();
        data.put("listening", listening);
        notifyListeners("voiceState", data);
    }

    private void notifyVoiceError(String code, String message) {
        JSObject data = new JSObject();
        data.put("code", code);
        data.put("message", message);
        notifyListeners("voiceError", data);
    }

    @Override
    protected void handleOnDestroy() {
        shouldContinue = false;
        sessionToken++;
        recognizerInstanceId++;
        mainHandler.removeCallbacksAndMessages(null);
        mainHandler.post(() -> destroyRecognizerOnMainThread(true));
        super.handleOnDestroy();
    }
}
