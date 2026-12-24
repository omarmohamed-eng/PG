package co.digitell.darbak;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.webkit.CookieManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** تقرأ مكان الموبايل وتبعته للسيرفر، حتى لو الشاشة مقفولة أو التطبيق في الخلفية. */
public class GpsService extends Service implements LocationListener {
    static final int EVERY_MS = 10000, SEND_MS = 15000, MAX = 3000, BATCH = 200;
    static final long IDLE_MS = 30 * 60000L; // تقف لوحدها بعد نص ساعة من غير رحلة أو توصيلات
    static volatile boolean running = false;
    static volatile long lastSent = 0;
    static volatile int pending = 0;
    static volatile String error = "";

    private HandlerThread thread;
    private Handler work;
    private LocationManager lm;
    private PowerManager.WakeLock lock;
    private SharedPreferences prefs;
    private JSONArray queue = new JSONArray();
    private long lastPoint = 0, lastGps = 0, idleSince = 0;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences("gps", MODE_PRIVATE);
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        thread = new HandlerThread("gps"); thread.start(); work = new Handler(thread.getLooper());
        try { queue = new JSONArray(prefs.getString("queue", "[]")); } catch (JSONException ignored) { queue = new JSONArray(); }
        pending = queue.length();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && i.getStringExtra("url") != null) prefs.edit().putString("url", i.getStringExtra("url")).putString("title", i.getStringExtra("title")).putString("text", i.getStringExtra("text")).apply();
        boolean ok = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        try {
            ServiceCompat.startForeground(this, 1, notification(), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
        } catch (RuntimeException e) { ok = false; } // النظام أعاد الخدمة والتطبيق مقفول: تشتغل لما السائق يفتحه
        if (!ok) { stopSelf(); return START_NOT_STICKY; }
        idleSince = 0;
        if (!running) { running = true; error = ""; begin(); }
        return START_STICKY;
    }

    private void begin() {
        lock = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "darbak:gps");
        lock.acquire(16 * 3600000L);
        listen(LocationManager.GPS_PROVIDER); listen(LocationManager.NETWORK_PROVIDER);
        work.postDelayed(tick, 3000);
    }

    private void listen(String provider) {
        try { if (lm.getAllProviders().contains(provider)) lm.requestLocationUpdates(provider, EVERY_MS, 0, this, thread.getLooper()); } catch (SecurityException ignored) { error = "denied"; }
    }

    private Notification notification() {
        String title = prefs.getString("title", null), text = prefs.getString("text", null);
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel("gps", "إرسال الموقع", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, "gps").setSmallIcon(R.drawable.ic_gps).setColor(0xFF0F6B5C).setContentTitle(title != null ? title : "مكانك بيوصل للشركة").setContentText(text).setContentIntent(open).setOngoing(true).build();
    }

    @Override
    public void onLocationChanged(Location l) {
        long now = System.currentTimeMillis();
        boolean gps = LocationManager.GPS_PROVIDER.equals(l.getProvider());
        if (gps) lastGps = now; else if (now - lastGps < 60000) return; // موقع الشبكة بديل لما الـ GPS ينقطع
        if (now - lastPoint < 8000) return;
        lastPoint = now;
        try {
            JSONObject p = new JSONObject().put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("accuracy", l.getAccuracy()).put("at", now);
            if (l.hasSpeed()) p.put("speed", l.getSpeed());
            if (l.hasBearing()) p.put("heading", l.getBearing());
            int bat = ((BatteryManager) getSystemService(BATTERY_SERVICE)).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            if (bat > 0 && bat <= 100) p.put("battery", bat);
            queue.put(p); while (queue.length() > MAX) queue.remove(0);
            pending = queue.length();
        } catch (JSONException ignored) { /* قيمة غير رقمية من الجهاز */ }
    }

    // الأجهزة القديمة تنادي هذه الدوال
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }
    @SuppressWarnings("deprecation") @Override public void onStatusChanged(String p, int s, Bundle b) { }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            try { while (queue.length() > 0 && send()) { /* باقي النقاط المحفوظة */ } } catch (IOException | JSONException e) { error = "net"; }
            prefs.edit().putString("queue", queue.length() > 1 ? queue.toString() : "[]").apply();
            if (running) work.postDelayed(this, SEND_MS);
        }
    };

    /** ترجع true لو فيه نقاط باقية تتبعت على طول */
    private boolean send() throws IOException, JSONException {
        String base = prefs.getString("url", ""), cookie = CookieManager.getInstance().getCookie(base);
        JSONArray part = new JSONArray(); int n = Math.min(BATCH, queue.length());
        for (int i = 0; i < n; i++) part.put(queue.get(i));
        HttpURLConnection c = (HttpURLConnection) new URL(base.replaceAll("/+$", "") + "/api/me/location").openConnection();
        try {
            c.setConnectTimeout(12000); c.setReadTimeout(12000); c.setRequestMethod("POST"); c.setDoOutput(true); c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Content-Type", "application/json"); if (cookie != null) c.setRequestProperty("Cookie", cookie);
            c.getOutputStream().write(new JSONObject().put("points", part).toString().getBytes(StandardCharsets.UTF_8));
            int code = c.getResponseCode();
            if (code == 401 || code == 403) { queue = new JSONArray(); pending = 0; error = "login"; end(); return false; }
            if (code >= 500 || code == 429) { error = "net"; return false; }
            for (int i = 0; i < n; i++) queue.remove(0);
            pending = queue.length();
            if (code != 200) return pending > 0;
            lastSent = System.currentTimeMillis(); error = "";
            boolean busy = new JSONObject(read(c.getInputStream())).optBoolean("work", true);
            if (busy) idleSince = 0; else if (idleSince == 0) idleSince = lastSent; else if (lastSent - idleSince > IDLE_MS) { end(); return false; }
            return pending > 0;
        } finally { c.disconnect(); }
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[2048]; int n;
        while ((n = in.read(b)) > 0 && o.size() < 65536) o.write(b, 0, n);
        return o.toString("UTF-8");
    }

    private void end() { running = false; new Handler(Looper.getMainLooper()).post(this::stopSelf); }

    @Override
    public void onDestroy() {
        running = false; pending = 0;
        lm.removeUpdates(this); work.removeCallbacksAndMessages(null);
        // نفس الموبايل ممكن يدخل منه سائق تاني: النقاط القديمة لا تتبعت باسمه
        prefs.edit().remove("queue").apply();
        thread.quitSafely(); if (lock != null && lock.isHeld()) lock.release();
        super.onDestroy();
    }
}
