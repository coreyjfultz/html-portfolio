package com.covenantsys.app;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Location while on the clock (only when the company turned it on). The web app calls
 * start() right after clocking in and stop() after clocking out; the server also stops it.
 */
@CapacitorPlugin(
    name = "Tracker",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
    }
)
public class TrackerPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        if (call.getString("url") == null || call.getString("token") == null) {
            call.reject("Missing tracking address");
            return;
        }
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "afterLocation");
            return;
        }
        afterLocation(call);
    }

    @PermissionCallback
    private void afterLocation(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("Location permission was not given", "denied");
            return;
        }
        // The "sharing your location" notification needs notification permission on Android 13+.
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "begin");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void begin(PluginCall call) {
        TrackerService.start(getContext(), call.getString("url"), call.getString("token"), call.getInt("every", 60),
            call.getString("title", "On the clock"), call.getString("text", "Sharing your location until you clock out."));
        JSObject r = new JSObject();
        r.put("running", true);
        call.resolve(r);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        TrackerService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("running", TrackerService.isActive(getContext()));
        r.put("permission", getPermissionState("location").toString().toLowerCase());
        call.resolve(r);
    }
}
