package co.digitell.nursery;

import android.app.DownloadManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.widget.Toast;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(PhonePlugin.class);
        super.onCreate(state);
        PhonePlugin.keep(getIntent());
        // كشوف Excel وملفات PDF: بتنزل في مجلد التنزيلات بنفس دخول المستخدم
        getBridge().getWebView().setDownloadListener((url, agent, disposition, mime, size) -> {
            String home = getBridge().getServerUrl();
            if (home == null || !url.startsWith(home + "/")) return;
            String name = URLUtil.guessFileName(url, disposition, mime);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url));
            r.setMimeType(mime);
            r.setTitle(name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            try {
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
                Toast.makeText(this, R.string.downloading, Toast.LENGTH_SHORT).show();
            } catch (RuntimeException e) {
                Toast.makeText(this, R.string.download_failed, Toast.LENGTH_LONG).show();
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        PhonePlugin.keep(intent);
    }

    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush(); // الدخول يفضل محفوظ لو النظام قفل التطبيق
    }
}
