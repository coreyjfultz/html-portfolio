package com.covenantsys.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.os.BatteryManager;
import android.os.Build;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Logger;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Shares the phone's location with the company server while the person is on the clock.
 *
 * Runs as a foreground service with a permanent notification ("sharing your location until you
 * clock out"), so it keeps going with the screen off. It posts straight to the server with the
 * tracking token it was given at clock-in; when the server says the shift is over (or the feature
 * was turned off), it stops itself. Nothing here runs unless the person clocked in from the app.
 */
public class TrackerService extends Service {

    static final String PREFS = "covenant_tracker";
    private static final String CHANNEL = "on_the_clock";
    private static final int NOTIFICATION_ID = 4242;
    private static final int MAX_QUEUE = 1000;

    private FusedLocationProviderClient fused;
    private final List<JSONObject> queue = new ArrayList<>();
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private long lastSend = 0;
    private int everySeconds = 60;
    private boolean sending = false;

    // ---- start / stop from the plugin

    static void start(Context ctx, String url, String token, int every, String title, String text) {
        ctx.getSharedPreferences(PREFS, MODE_PRIVATE).edit()
            .putString("url", url).putString("token", token).putInt("every", every)
            .putString("title", title).putString("text", text).putBoolean("active", true).apply();
        ContextCompat.startForegroundService(ctx, new Intent(ctx, TrackerService.class));
    }

    static void stop(Context ctx) {
        ctx.getSharedPreferences(PREFS, MODE_PRIVATE).edit().clear().apply();
        ctx.stopService(new Intent(ctx, TrackerService.class));
    }

    static boolean isActive(Context ctx) {
        return ctx.getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("active", false);
    }

    // ---- service

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!p.getBoolean("active", false) || p.getString("token", null) == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        everySeconds = Math.max(30, p.getInt("every", 60));
        try {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(p.getString("title", "On the clock"), p.getString("text", "Sharing your location until you clock out.")), type);
        } catch (Exception e) {
            // Location permission missing, or Android refused (e.g. started from the background).
            Logger.error("Covenant tracker", "Couldn't start location sharing", e);
            stopSelf();
            return START_NOT_STICKY;
        }
        startLocationUpdates();
        // Not sticky: if Android ever stops it, the app restarts sharing the next time it's opened.
        return START_NOT_STICKY;
    }

    private Notification notification(String title, String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Location while on the clock", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Shown while the app shares your location because you're clocked in.");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_location)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(pi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    private final LocationCallback callback = new LocationCallback() {
        @Override
        public void onLocationResult(LocationResult result) {
            for (Location l : result.getLocations()) add(l);
            if (System.currentTimeMillis() - lastSend >= everySeconds * 900L) send();
        }
    };

    @SuppressWarnings("MissingPermission")
    private void startLocationUpdates() {
        if (fused != null) return;
        fused = LocationServices.getFusedLocationProviderClient(this);
        LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, everySeconds * 1000L)
            .setMinUpdateIntervalMillis(Math.max(15000L, everySeconds * 500L))
            .setMaxUpdateDelayMillis(everySeconds * 2000L)
            .build();
        try {
            fused.requestLocationUpdates(req, callback, Looper.getMainLooper());
        } catch (SecurityException e) {
            Logger.error("Covenant tracker", "Location permission was removed", e);
            stopSelf();
        }
    }

    private void add(Location l) {
        try {
            JSONObject o = new JSONObject();
            o.put("lat", l.getLatitude());
            o.put("lng", l.getLongitude());
            if (l.hasAccuracy()) o.put("accuracy", l.getAccuracy());
            if (l.hasSpeed()) o.put("speed", l.getSpeed());
            if (l.hasBearing()) o.put("heading", l.getBearing());
            o.put("time", l.getTime());
            BatteryManager bm = (BatteryManager) getSystemService(BATTERY_SERVICE);
            if (bm != null) o.put("battery", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
            synchronized (queue) {
                queue.add(o);
                while (queue.size() > MAX_QUEUE) queue.remove(0);
            }
        } catch (Exception ignored) { }
    }

    private void send() {
        final List<JSONObject> batch;
        synchronized (queue) {
            if (sending || queue.isEmpty()) return;
            sending = true;
            batch = new ArrayList<>(queue.subList(0, Math.min(queue.size(), 200)));
        }
        lastSend = System.currentTimeMillis();
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        final String url = p.getString("url", null), token = p.getString("token", null);
        net.execute(() -> {
            boolean stopNow = false, delivered = false;
            HttpURLConnection c = null;
            try {
                JSONObject body = new JSONObject().put("points", new JSONArray(batch));
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setRequestMethod("POST");
                c.setConnectTimeout(15000);
                c.setReadTimeout(20000);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setRequestProperty("Authorization", "Bearer " + token);
                c.setRequestProperty("X-Device", (Build.MANUFACTURER + " " + Build.MODEL).trim());
                try (OutputStream out = c.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
                int code = c.getResponseCode();
                if (code == 200) {
                    delivered = true;
                    JSONObject r = new JSONObject(read(c.getInputStream()));
                    stopNow = r.optBoolean("stop", false);
                    int every = r.optInt("every", everySeconds);
                    if (every != everySeconds && every >= 30) everySeconds = every;
                } else if (code == 401 || code == 403 || code == 404) {
                    stopNow = true;
                }
            } catch (Exception e) {
                // No signal: keep the points and try again with the next location.
            } finally {
                if (c != null) c.disconnect();
                synchronized (queue) {
                    if (delivered) queue.removeAll(batch);
                    sending = false;
                }
            }
            if (stopNow) {
                Logger.info("Covenant tracker", "Server ended location sharing (clocked out or turned off)");
                stop(getApplicationContext());
            }
        });
    }

    private static String read(InputStream in) throws Exception {
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    @Override
    public void onDestroy() {
        if (fused != null) fused.removeLocationUpdates(callback);
        send(); // last points before stopping
        net.shutdown();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
