package com.homeroads.dronear;

import android.app.Application;
import android.content.Context;
import android.util.Log;

import com.cySdkyc.clx.Helper;

public class DroneApp extends Application {
    /** Null when DJI's SDK loaded; otherwise what went wrong. The demo works either way. */
    static String sdkProblem;

    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        Prefs prefs = new Prefs(this);
        // DJI's loader is native code. If it takes the whole app down, skip it on the next start,
        // so that the person sees a message instead of an app that never opens.
        if (prefs.sdkLoadPending()) {
            sdkProblem = "DJI's software crashed while starting on this phone.";
            prefs.setSdkLoadPending(false);
            return;
        }
        prefs.setSdkLoadPending(true);
        try {
            Helper.install(this);
        } catch (Throwable t) {
            Log.e("HomeRoadsDrone", "DJI SDK did not load", t);
            sdkProblem = "DJI's software does not start on this phone (" + t.getClass().getSimpleName() + ").";
        }
        prefs.setSdkLoadPending(false);
    }
}
