package app.secureops.mobile;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Remembers which company's SecureOps server the app opens, and switches between them.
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

    private void restart() {
        Activity a = getActivity();
        if (a != null) a.runOnUiThread(a::recreate);
    }
}
