package co.digitell.nursery;

import android.content.Context;
import android.content.Intent;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** اللي المتصفح ما بيعملوش جوه التطبيق: إشعارات والتطبيق مقفول، والطباعة، وفتح الشاشة من الإشعار */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    static final String LINK = "link";
    private static String link;

    static void keep(Intent intent) {
        String l = intent == null ? null : intent.getStringExtra(LINK);
        if (l != null && l.startsWith("#/")) link = l;
        if (intent != null) intent.removeExtra(LINK);
    }

    @PluginMethod
    public void alerts(PluginCall call) {
        String home = getBridge().getServerUrl();
        if (Boolean.TRUE.equals(call.getBoolean("on", false)) && home != null) {
            Integer after = call.getInt("after", 0);
            NewsWorker.start(getContext(), home, call.getString("lang", "ar"), after == null ? 0 : after);
        } else {
            NewsWorker.stop(getContext());
        }
        call.resolve();
    }

    @PluginMethod
    public void link(PluginCall call) {
        JSObject o = new JSObject();
        o.put(LINK, link);
        link = null;
        call.resolve(o);
    }

    @PluginMethod
    public void print(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WebView web = getBridge().getWebView();
            String title = web.getTitle() == null ? getContext().getString(R.string.app_name) : web.getTitle();
            PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            pm.print(title, web.createPrintDocumentAdapter(title), new PrintAttributes.Builder().build());
            call.resolve();
        });
    }
}
