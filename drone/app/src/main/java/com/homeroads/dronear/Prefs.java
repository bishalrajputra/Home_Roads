package com.homeroads.dronear;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;

import com.homeroads.dronear.core.Lens;
import com.homeroads.dronear.core.Place;

import java.util.EnumSet;
import java.util.Set;

/** Everything the app remembers between starts. */
final class Prefs {
    private final SharedPreferences store;

    Prefs(Context context) {
        store = context.getSharedPreferences("settings", Context.MODE_PRIVATE);
    }

    String appKey() { return store.getString("appKey", ""); }
    void setAppKey(String key) { store.edit().putString("appKey", key).apply(); }

    boolean sdkLoadPending() { return store.getBoolean("sdkLoadPending", false); }

    // Must reach the disk before the risky step, so not apply().
    @SuppressLint("ApplySharedPref")
    void setSdkLoadPending(boolean pending) { store.edit().putBoolean("sdkLoadPending", pending).commit(); }

    boolean english() { return store.getBoolean("english", true); }
    void setEnglish(boolean on) { store.edit().putBoolean("english", on).apply(); }

    boolean roadNames() { return store.getBoolean("roadNames", true); }
    void setRoadNames(boolean on) { store.edit().putBoolean("roadNames", on).apply(); }

    boolean roadLines() { return store.getBoolean("roadLines", false); }
    void setRoadLines(boolean on) { store.edit().putBoolean("roadLines", on).apply(); }

    Set<Place.Kind> kinds() {
        Set<Place.Kind> on = EnumSet.noneOf(Place.Kind.class);
        for (Place.Kind k : Place.Kind.values()) if (store.getBoolean("kind_" + k, true)) on.add(k);
        return on;
    }

    void setKinds(Set<Place.Kind> on) {
        SharedPreferences.Editor e = store.edit();
        for (Place.Kind k : Place.Kind.values()) e.putBoolean("kind_" + k, on.contains(k));
        e.apply();
    }

    float yawTrim() { return store.getFloat("yawTrim", 0); }
    float pitchTrim() { return store.getFloat("pitchTrim", 0); }
    float focal() { return store.getFloat("focal", (float) Lens.MAVIC_2_PRO_WIDE); }
    int videoDelay() { return store.getInt("videoDelay", 200); }

    void setAlignment(float yaw, float pitch, float focal, int delay) {
        store.edit().putFloat("yawTrim", yaw).putFloat("pitchTrim", pitch)
                .putFloat("focal", focal).putInt("videoDelay", delay).apply();
    }
}
