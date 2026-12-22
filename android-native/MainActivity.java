package com.magex.readings;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register custom native plugins BEFORE super.onCreate() so Capacitor's Bridge loads them
        registerPlugin(NativeVoicePlugin.class);
        registerPlugin(NativeFileExportPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
