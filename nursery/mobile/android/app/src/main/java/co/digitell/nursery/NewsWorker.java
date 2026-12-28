package co.digitell.nursery;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.CookieManager;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** كل ربع ساعة: يسأل السيرفر عن الإشعارات الجديدة ويعرضها، من غير خدمة إشعارات خارجية */
public class NewsWorker extends Worker {

    private static final String JOB = "news", CALM = "news", URGENT = "urgent";

    public NewsWorker(@NonNull Context c, @NonNull WorkerParameters p) {
        super(c, p);
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("news", Context.MODE_PRIVATE);
    }

    static void start(Context c, String home, String lang, long after) {
        prefs(c).edit().putString("home", home).putString("lang", "en".equals(lang) ? "en" : "ar").putLong("after", after).remove("shown").apply();
        channels(c);
        PeriodicWorkRequest r = new PeriodicWorkRequest.Builder(NewsWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(JOB, ExistingPeriodicWorkPolicy.KEEP, r);
    }

    static void stop(Context c) {
        WorkManager.getInstance(c).cancelUniqueWork(JOB);
        prefs(c).edit().clear().apply();
        NotificationManagerCompat.from(c).cancelAll();
    }

    private static void channels(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(CALM, c.getString(R.string.channel_news), NotificationManager.IMPORTANCE_DEFAULT));
        m.createNotificationChannel(new NotificationChannel(URGENT, c.getString(R.string.channel_urgent), NotificationManager.IMPORTANCE_HIGH));
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences p = prefs(c);
        String home = p.getString("home", null);
        if (home == null) return Result.success();
        HttpURLConnection h = null;
        try {
            String cookie = CookieManager.getInstance().getCookie(home);
            if (cookie == null) return Result.success();
            h = (HttpURLConnection) new URL(home + "/api/notes/new?lang=" + p.getString("lang", "ar") + "&after=" + p.getLong("after", 0)).openConnection();
            h.setRequestProperty("Cookie", cookie);
            h.setConnectTimeout(15000);
            h.setReadTimeout(20000);
            int code = h.getResponseCode();
            if (code == 401) { stop(c); return Result.success(); }
            if (code != 200) return Result.success();
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[8192];
                for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
            }
            JSONObject o = new JSONObject(buf.toString("UTF-8"));
            JSONArray list = o.getJSONArray("list");
            long after = o.getLong("after");
            Set<String> shown = p.getStringSet("shown", new HashSet<>()), keep = new HashSet<>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject x = list.getJSONObject(i);
                long id = x.getLong("id");
                if (!shown.contains(String.valueOf(id))) show(c, (int) id, x);
                if (id > after) keep.add(String.valueOf(id)); // العاجل اللي اتعرض قبل العادي المستني
            }
            p.edit().putLong("after", after).putStringSet("shown", keep).apply();
        } catch (Exception e) {
            return Result.success(); // من غير نت: المحاولة الجاية بعد ربع ساعة
        } finally {
            if (h != null) h.disconnect();
        }
        return Result.success();
    }

    private static void show(Context c, int id, JSONObject x) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        boolean urgent = x.optBoolean("urgent");
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra(PhonePlugin.LINK, x.optString("link"));
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, urgent ? URGENT : CALM)
            .setSmallIcon(R.drawable.ic_note)
            .setColor(0xFF6B2F8A)
            .setContentTitle(x.optString("title"))
            .setContentText(x.optString("body"))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(x.optString("body")))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE) // اسم الطفل ما يظهرش والموبايل مقفول
            .setPriority(urgent ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        NotificationManagerCompat.from(c).notify(id, b.build());
    }
}
