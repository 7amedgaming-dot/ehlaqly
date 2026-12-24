package com.ehlaqly.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(EhlaqlyLocationPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
