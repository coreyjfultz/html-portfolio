package com.covenantsys.app;

import android.os.Bundle;
import android.webkit.CookieManager;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;
import com.getcapacitor.Logger;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Opens the company's Covenant Systems server inside the app once an address has been chosen
 * (see CompanyPlugin); until then, the bundled "company address" screen.
 *
 * The company server is loaded as the app's own origin, so the native features (push
 * notifications, "Change company") are available to it and to nothing else.
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(CompanyPlugin.class);
        registerPlugin(TrackerPlugin.class);
        String url = CompanyPlugin.savedUrl(this);
        if (url != null) {
            try {
                JSONObject json = new JSONObject(readAsset("capacitor.config.json"));
                JSONObject server = json.optJSONObject("server");
                if (server == null) server = new JSONObject();
                server.put("url", url);
                if (url.startsWith("http://")) server.put("cleartext", true);
                json.put("server", server);
                config = new CapConfig(getAssets(), json);
            } catch (Exception e) {
                Logger.error("Covenant Systems", "Couldn't open the saved company address", e);
            }
        }
        super.onCreate(savedInstanceState);
        CookieManager.getInstance().setAcceptCookie(true);
    }

    @Override
    public void onPause() {
        super.onPause();
        // Keep the sign-in cookie if Android closes the app in the background.
        CookieManager.getInstance().flush();
    }

    private String readAsset(String name) throws Exception {
        try (InputStream in = getAssets().open(name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}
