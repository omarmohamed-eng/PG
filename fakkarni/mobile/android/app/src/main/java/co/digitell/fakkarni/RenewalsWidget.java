package co.digitell.fakkarni;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Home screen widget: the next renewals and what is left this month. */
public class RenewalsWidget extends AppWidgetProvider {
    private static final String PREFS = "widget";
    private static final int[] ROWS = { R.id.row1, R.id.row2, R.id.row3 };
    private static final int[] NAMES = { R.id.name1, R.id.name2, R.id.name3 };
    private static final int[] WHENS = { R.id.when1, R.id.when2, R.id.when3 };

    static void save(Context c, String data) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("data", data).apply();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, RenewalsWidget.class));
        if (ids.length > 0) m.updateAppWidget(ids, build(c));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        m.updateAppWidget(ids, build(c));
    }

    private static RemoteViews build(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.renewals_widget);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.widget, PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        for (int row : ROWS) v.setViewVisibility(row, View.GONE);
        v.setTextViewText(R.id.left, "");
        String raw = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", "");
        try {
            if (raw.isEmpty()) throw new JSONException("empty");
            JSONObject d = new JSONObject(raw);
            boolean ar = "ar".equals(d.optString("lang"));
            String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            String left = d.optString("left");
            if (!left.isEmpty() && today.compareTo(d.optString("upto")) <= 0) v.setTextViewText(R.id.left, (ar ? "فاضل معاك " : "Left ") + left);
            JSONArray list = d.getJSONArray("list");
            for (int i = 0; i < ROWS.length && i < list.length(); i++) {
                JSONObject r = list.getJSONObject(i);
                long n = days(today, r.getString("d"));
                String amount = r.optString("a");
                v.setViewVisibility(ROWS[i], View.VISIBLE);
                v.setTextViewText(NAMES[i], r.getString("n"));
                v.setTextViewText(WHENS[i], when(n, ar) + (amount.isEmpty() ? "" : " · " + amount));
                v.setTextColor(WHENS[i], n <= 1 ? 0xFFFFB86B : 0xFFA9A8C0);
            }
            v.setViewVisibility(R.id.empty, list.length() == 0 ? View.VISIBLE : View.GONE);
            v.setTextViewText(R.id.empty, ar ? "مفيش تجديدات قريبة" : "Nothing coming up");
        } catch (JSONException | java.text.ParseException e) {
            v.setViewVisibility(R.id.empty, View.VISIBLE);
            v.setTextViewText(R.id.empty, c.getString(R.string.widget_empty));
        }
        return v;
    }

    private static long days(String from, String to) throws java.text.ParseException {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return Math.round((f.parse(to).getTime() - f.parse(from).getTime()) / 86400000.0);
    }

    private static String when(long n, boolean ar) {
        if (n < 0) return ar ? "فات ميعاده" : "Late";
        if (n == 0) return ar ? "النهارده" : "Today";
        if (n == 1) return ar ? "بكرة" : "Tomorrow";
        if (!ar) return "In " + n + " days";
        return n == 2 ? "بعد يومين" : "بعد " + n + (n <= 10 ? " أيام" : " يوم");
    }
}
