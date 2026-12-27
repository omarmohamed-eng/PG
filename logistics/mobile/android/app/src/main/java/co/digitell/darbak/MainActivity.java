package co.digitell.darbak;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(DriverGpsPlugin.class);
        super.onCreate(state);
    }
}
