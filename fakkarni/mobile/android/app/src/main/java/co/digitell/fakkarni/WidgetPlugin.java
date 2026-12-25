package co.digitell.fakkarni;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Keeps the widget's summary in the app's private storage. It never leaves the phone. */
@CapacitorPlugin(name = "FakkarniWidget")
public class WidgetPlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        RenewalsWidget.save(getContext(), call.getString("data", ""));
        call.resolve();
    }
}
