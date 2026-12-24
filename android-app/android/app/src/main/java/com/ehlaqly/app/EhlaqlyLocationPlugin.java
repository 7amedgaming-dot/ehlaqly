package com.ehlaqly.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.location.LocationManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * What the web page can't know or do (src/lib/location-status.ts): is the phone's location service on, was the permission
 * refused for good, and opening the right settings screen. The reading itself stays with the web view.
 */
@CapacitorPlugin(
    name = "EhlaqlyLocation",
    permissions = {
        @Permission(strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }, alias = "location"),
        // «approximate» alone also counts as allowed
        @Permission(strings = { Manifest.permission.ACCESS_COARSE_LOCATION }, alias = "coarse")
    }
)
public class EhlaqlyLocationPlugin extends Plugin {

    private JSObject current() {
        PermissionState state = getPermissionState("coarse");
        LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        JSObject out = new JSObject();
        out.put("permission", state == PermissionState.GRANTED ? "granted" : state == PermissionState.DENIED ? "denied" : "prompt");
        out.put("services", manager != null && LocationManagerCompat.isLocationEnabled(manager));
        return out;
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(current());
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (getPermissionState("coarse") == PermissionState.GRANTED) call.resolve(current());
        else requestPermissionForAlias("location", call, "answered");
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        call.resolve(current());
    }

    @PluginMethod
    public void openLocationSettings(PluginCall call) {
        open(call, new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        open(call, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null)));
    }

    private void open(PluginCall call, Intent intent) {
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("no settings screen", e);
        }
    }
}
