package com.covenantsys.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Remembers which company's Covenant Systems server the app opens, and switches between them.
 * The address is the only thing stored; everything else lives on the company's server.
 */
@CapacitorPlugin(name = "Company")
public class CompanyPlugin extends Plugin {

    private static final String PREFS = "secureops";
    private static final String KEY_URL = "company_url";
    private static final String KEY_LAST = "last_company_url";

    static String savedUrl(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_URL, null);
    }

    /** https://host[:port] only. Plain http is allowed in debug builds, for testing on a local network. */
    static String clean(String raw) {
        if (raw == null) return null;
        Uri u = Uri.parse(raw.trim());
        String scheme = u.getScheme();
        if (u.getHost() == null || u.getHost().isEmpty()) return null;
        if (!"https".equals(scheme) && !("http".equals(scheme) && BuildConfig.DEBUG)) return null;
        return scheme + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    @PluginMethod
    public void get(PluginCall call) {
        SharedPreferences p = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject r = new JSObject();
        r.put("url", p.getString(KEY_URL, null));
        r.put("last", p.getString(KEY_LAST, null));
        r.put("platform", "android");
        r.put("version", BuildConfig.VERSION_NAME);
        call.resolve(r);
    }

    @PluginMethod
    public void allowsInsecure(PluginCall call) {
        JSObject r = new JSObject();
        r.put("value", BuildConfig.DEBUG);
        call.resolve(r);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String url = clean(call.getString("url"));
        if (url == null) {
            call.reject("That isn't a valid secure (https://) address.");
            return;
        }
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_URL, url).putString(KEY_LAST, url).apply();
        call.resolve();
        restart();
    }

    /** "Change company": forget the address and show the first screen again. */
    @PluginMethod
    public void reset(PluginCall call) {
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_URL).apply();
        call.resolve();
        restart();
    }

    @PluginMethod
    public void reload(PluginCall call) {
        call.resolve();
        restart();
    }

    /**
     * Puts a shortcut on the home screen with the company's own name and icon (Android asks the
     * person to confirm). It opens this app, same as the Covenant Systems icon.
     */
    @PluginMethod
    public void addShortcut(PluginCall call) {
        Context ctx = getContext();
        String name = call.getString("name", "Covenant Systems");
        String icon = call.getString("icon", "");
        if (!ShortcutManagerCompat.isRequestPinShortcutSupported(ctx)) {
            call.reject("This phone's home screen doesn't support adding shortcuts.");
            return;
        }
        IconCompat iconCompat;
        try {
            byte[] bytes = Base64.decode(icon.replaceFirst("^data:[^,]*,", ""), Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp == null) throw new IllegalArgumentException("no image");
            iconCompat = IconCompat.createWithBitmap(Bitmap.createScaledBitmap(bmp, 192, 192, true));
        } catch (Exception e) {
            iconCompat = IconCompat.createWithResource(ctx, R.mipmap.ic_launcher);
        }
        Intent open = new Intent(ctx, MainActivity.class).setAction(Intent.ACTION_MAIN);
        String label = name.length() > 25 ? name.substring(0, 25) : name;
        ShortcutInfoCompat info = new ShortcutInfoCompat.Builder(ctx, "company")
            .setShortLabel(label)
            .setLongLabel(name)
            .setIcon(iconCompat)
            .setIntent(open)
            .build();
        boolean asked = ShortcutManagerCompat.requestPinShortcut(ctx, info, null);
        JSObject r = new JSObject();
        r.put("requested", asked);
        call.resolve(r);
    }

    /**
     * Buttons on the "can't reach your company" screen. That screen is shown from inside the app
     * (https://localhost/offline.html), where the app's JavaScript bridge isn't available, so its
     * buttons open /__covenant/retry or /__covenant/change instead and we act on them here.
     */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String path = url.getPath();
        if (!"localhost".equalsIgnoreCase(url.getHost()) || path == null || !path.startsWith("/__covenant/")) return null;
        if (path.equals("/__covenant/change")) {
            getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_URL).apply();
        }
        restart(); // "retry": open the saved company address again
        return true;
    }

    private void restart() {
        Activity a = getActivity();
        if (a != null) a.runOnUiThread(a::recreate);
    }
}
