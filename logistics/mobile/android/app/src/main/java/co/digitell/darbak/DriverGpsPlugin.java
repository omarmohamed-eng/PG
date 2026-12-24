package co.digitell.darbak;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.CookieManager;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** يربط صفحة البرنامج بخدمة الموقع: تشغيل، إيقاف، حالة. */
@CapacitorPlugin(
    name = "DriverGps",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "notify", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class DriverGpsPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) requestPermissionForAlias("location", call, "afterLocation");
        else afterLocation(call);
    }

    @PermissionCallback
    private void afterLocation(PluginCall call) {
        if (!hasFine()) { status(call); return; }
        // الإشعار اختياري: لو اترفض الخدمة تشتغل عادي
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notify") == PermissionState.PROMPT) requestPermissionForAlias("notify", call, "afterNotify");
        else afterNotify(call);
    }

    @PermissionCallback
    private void afterNotify(PluginCall call) {
        CookieManager.getInstance().flush();
        Intent i = new Intent(getContext(), GpsService.class).putExtra("url", bridge.getServerUrl()).putExtra("title", call.getString("title")).putExtra("text", call.getString("text"));
        try { ContextCompat.startForegroundService(getContext(), i); } catch (RuntimeException e) { call.reject(e.getMessage()); return; }
        askBattery();
        status(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), GpsService.class));
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        JSObject o = new JSObject();
        o.put("running", GpsService.running);
        o.put("allowed", hasFine());
        o.put("gps", LocationManagerCompat.isLocationEnabled(lm));
        o.put("sent", GpsService.lastSent);
        o.put("pending", GpsService.pending);
        o.put("error", GpsService.error);
        call.resolve(o);
    }

    /** what: app لإعدادات التطبيق، أو gps لتشغيل الموقع في الموبايل */
    @PluginMethod
    public void settings(PluginCall call) {
        Intent i = "gps".equals(call.getString("what")) ? new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        getActivity().startActivity(i);
        call.resolve();
    }

    private boolean hasFine() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    // بعض الموبايلات توقف البرامج لتوفير البطارية. نطلب الاستثناء مرة واحدة
    @SuppressLint("BatteryLife")
    private void askBattery() {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        android.content.SharedPreferences p = getContext().getSharedPreferences("gps", Context.MODE_PRIVATE);
        if (pm.isIgnoringBatteryOptimizations(getContext().getPackageName()) || p.getBoolean("asked", false)) return;
        p.edit().putBoolean("asked", true).apply();
        try { getActivity().startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()))); } catch (RuntimeException ignored) { /* الموبايل لا يدعمها */ }
    }
}
