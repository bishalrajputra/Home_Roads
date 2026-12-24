package com.homeroads.dronear;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.homeroads.dronear.core.DemoFlight;
import com.homeroads.dronear.core.Lens;
import com.homeroads.dronear.core.MapData;
import com.homeroads.dronear.core.Place;
import com.homeroads.dronear.core.Pose;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

public class MainActivity extends Activity implements MapStore.Listener {
    private static final int ASK_FOR_DRONE = 1;
    private static final int ASK_FOR_LOCATION = 2;
    private static final int ASK_FOR_STORAGE = 3;

    interface Spot {
        void at(double lat, double lon, String name);
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private Prefs prefs;
    private MapStore store;
    private FrameLayout root;
    private AspectFrame stage;
    OverlayView overlay;
    private TextView status;
    private TextView notice;
    private TextView alignInfo;
    private View menu, flightButtons, alignPanel;

    private DroneLink link;
    private DemoFlight demo;
    private long demoStart;
    private String linkMessage, mapMessage;
    private Spot waitingForLocation;
    private int videoDelay;
    private TextureView video;
    private Recorder recorder;
    private Button recordButton;

    // --- Screen ---

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = new Prefs(this);
        store = new MapStore(this, this);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);
        buildFlightScreen();
        buildMenu();
        applySettings();
        showMenu();
        main.post(tick);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override protected void onStop() {
        // Android stops giving the app frames in the background, so finish the file properly now.
        stopRecording();
        super.onStop();
    }

    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        stopFlight();
        store.close();
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        if (alignPanel.getVisibility() == View.VISIBLE) closeAlign();
        else if (menu.getVisibility() != View.VISIBLE) showMenu();
        else super.onBackPressed();
    }

    private void buildFlightScreen() {
        stage = new AspectFrame(this);
        overlay = new OverlayView(this);
        overlay.source = new OverlayView.PoseSource() {
            @Override public Pose pose() { return currentPose(); }
        };
        stage.addView(overlay, fill());
        root.addView(stage, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));

        status = label(13);
        status.setBackground(pill(0xB3101820));
        status.setPadding(dp(12), dp(5), dp(12), dp(5));
        root.addView(status, at(Gravity.TOP | Gravity.LEFT, 12, 10));

        notice = label(16);
        notice.setGravity(Gravity.CENTER);
        notice.setBackground(pill(0xD6101820));
        notice.setPadding(dp(18), dp(10), dp(18), dp(10));
        root.addView(notice, at(Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL, 0, 18));

        LinearLayout buttons = new LinearLayout(this);
        recordButton = button("● Record", new Runnable() { @Override public void run() { toggleRecording(); } });
        buttons.addView(recordButton);
        buttons.addView(button("Names", new Runnable() { @Override public void run() { chooseNames(); } }));
        buttons.addView(button("Align", new Runnable() { @Override public void run() { openAlign(); } }));
        buttons.addView(button("Menu", new Runnable() { @Override public void run() { showMenu(); } }));
        flightButtons = buttons;
        root.addView(buttons, at(Gravity.TOP | Gravity.RIGHT, 12, 6));
        alignPanel = buildAlignPanel();
        root.addView(alignPanel, at(Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL, 0, 12));
    }

    private void buildMenu() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        column.setPadding(dp(24), dp(20), dp(24), dp(20));
        TextView title = label(26);
        title.setText(R.string.app_name);
        title.setGravity(Gravity.CENTER);
        column.addView(title);
        TextView line = label(15);
        line.setText("Real place and road names over your drone's live video");
        line.setTextColor(0xFFB9C4CE);
        line.setGravity(Gravity.CENTER);
        line.setPadding(0, dp(2), 0, dp(14));
        column.addView(line);
        addMenuButton(column, "Fly with my drone", new Runnable() { @Override public void run() { startDrone(); } });
        addMenuButton(column, "Demo flight (no drone needed)", new Runnable() {
            @Override public void run() {
                chooseSpot("Demo flight over…", new Spot() {
                    @Override public void at(double lat, double lon, String name) { startDemo(lat, lon); }
                });
            }
        });
        addMenuButton(column, "Save an area to use without internet", new Runnable() {
            @Override public void run() {
                chooseSpot("Save the area around…", new Spot() {
                    @Override public void at(double lat, double lon, String name) { saveArea(lat, lon, name); }
                });
            }
        });
        addMenuButton(column, "DJI App Key", new Runnable() { @Override public void run() { askForKey(false); } });
        TextView credit = label(12);
        credit.setText("Map names © OpenStreetMap contributors. This app only shows video and names. It never steers the drone.");
        credit.setTextColor(0xFF8C98A3);
        credit.setGravity(Gravity.CENTER);
        credit.setPadding(0, dp(12), 0, 0);
        column.addView(credit);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(0xFF14283C);
        column.setGravity(Gravity.CENTER);
        scroll.addView(column, new ViewGroup.LayoutParams(-1, -2));
        menu = scroll;
        root.addView(menu, fill());
    }

    private void addMenuButton(LinearLayout column, String text, Runnable action) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(360), -2);
        p.setMargins(0, dp(3), 0, dp(3));
        column.addView(button(text, action), p);
    }

    private void showMenu() {
        stopFlight();
        closeAlign();
        menu.setVisibility(View.VISIBLE);
        flightButtons.setVisibility(View.GONE);
        status.setVisibility(View.GONE);
        linkMessage = null;
        refreshNotice();
    }

    private void showFlight() {
        menu.setVisibility(View.GONE);
        flightButtons.setVisibility(View.VISIBLE);
        status.setVisibility(View.VISIBLE);
        refreshNotice();
    }

    // --- Flying ---

    private void stopFlight() {
        stopRecording();
        demo = null;
        video = null;
        overlay.demo = false;
        if (link != null) {
            link.close();
            link = null;
        }
        // The video view goes too, so each flight starts with a fresh one.
        if (stage.getChildCount() > 1) stage.removeViewAt(0);
        stage.setAspect(16.0 / 9.0);
    }

    void startDemo(double lat, double lon) {
        stopFlight();
        demo = new DemoFlight(lat, lon);
        demoStart = SystemClock.uptimeMillis();
        overlay.demo = true;
        overlay.labeler.setTakeoff(lat, lon);
        showFlight();
    }

    private void startDrone() {
        if (DroneApp.sdkProblem != null) {
            say("The drone link cannot start", DroneApp.sdkProblem
                    + " The demo still works. Close the app fully and open it to try again.");
            return;
        }
        if (prefs.appKey().isEmpty()) {
            askForKey(true);
            return;
        }
        List<String> missing = new ArrayList<>();
        List<String> wanted = new ArrayList<>();
        wanted.add(Manifest.permission.ACCESS_FINE_LOCATION);
        wanted.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        wanted.add(Manifest.permission.READ_PHONE_STATE);
        if (Build.VERSION.SDK_INT <= 29) wanted.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        for (String p : wanted) {
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
        }
        if (missing.isEmpty()) connectDrone();
        else requestPermissions(missing.toArray(new String[0]), ASK_FOR_DRONE);
    }

    private void connectDrone() {
        stopFlight();
        final DroneLink l = new DroneLink(this, new DroneLink.Listener() {
            @Override public void onLinkStatus(String message) {
                linkMessage = message;
                refreshNotice();
            }
            @Override public void onTakeoffPoint(double lat, double lon) {
                overlay.labeler.setTakeoff(lat, lon);
            }
            @Override public void onVideoSize(int width, int height) {
                stage.setAspect(width / (double) height);
            }
        });
        link = l;
        video = new TextureView(this);
        video.setSurfaceTextureListener(l);
        stage.addView(video, 0, fill());
        showFlight();
        try {
            l.start(prefs.appKey());
        } catch (Throwable t) {
            // DJI's code is unpacked while the app runs, so a phone it does not suit shows up here.
            android.util.Log.e("HomeRoadsDrone", "DJI SDK failed to start", t);
            link = null;
            showMenu();
            say("The drone link cannot start", "DJI's software does not run on this phone ("
                    + t.getClass().getSimpleName() + "). The demo still works.");
        }
    }

    // --- Recording ---

    private void toggleRecording() {
        if (recorder != null) {
            stopRecording();
            return;
        }
        if (Build.VERSION.SDK_INT < 29
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, ASK_FOR_STORAGE);
            return;
        }
        Recorder r = new Recorder(this, overlay, video, new Recorder.Failed() {
            @Override public void onFailed() {
                main.post(new Runnable() { @Override public void run() { stopRecording(); } });
            }
        });
        try {
            r.start();
            recorder = r;
            recordButton.setTextColor(0xFFFF6B6B);
            recordButton.setText("■ Stop 0:00");
        } catch (java.io.IOException e) {
            say("Recording did not start", "This phone could not start a video. Free up some storage, or use the phone's own screen recorder.");
        }
    }

    private void stopRecording() {
        if (recorder == null) return;
        boolean saved = recorder.stop();
        recorder = null;
        recordButton.setTextColor(Color.WHITE);
        recordButton.setText("● Record");
        Toast.makeText(this, saved ? "Video saved in your gallery (Movies/HomeRoadsDrone)"
                : "No video was saved", Toast.LENGTH_LONG).show();
    }

    private Pose currentPose() {
        long now = SystemClock.uptimeMillis();
        if (demo != null) return demo.at((now - demoStart) / 1000.0, now);
        return link == null ? null : link.poses.at(now - videoDelay);
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            Pose p = demo != null ? currentPose() : link == null ? null : link.poses.latest();
            if (p != null) store.moveTo(p.lat, p.lon);
            status.setText(statusText(p));
            status.setTextColor(link != null && link.batteryPercent >= 0 && link.batteryPercent <= 25
                    ? 0xFFFF6B6B : Color.WHITE);
            if (recorder != null) {
                long t = recorder.seconds();
                recordButton.setText(String.format(Locale.ROOT, "■ Stop %d:%02d", t / 60, t % 60));
            }
            main.postDelayed(this, 500);
        }
    };

    private String statusText(Pose p) {
        if (demo != null) return String.format(Locale.ROOT, "DEMO, not a real flight  ·  Height %.0f m", p.height);
        if (link == null || !link.connected) return "Drone not connected";
        StringBuilder s = new StringBuilder();
        s.append(p == null ? "Waiting for GPS" : String.format(Locale.ROOT, "Height %.0f m", p.height));
        double away = link.homeDistance;
        if (!Double.isNaN(away)) s.append(String.format(Locale.ROOT, "  ·  From home %.0f m", away));
        s.append("  ·  GPS ").append(link.satellites);
        if (link.batteryPercent >= 0) s.append("  ·  Battery ").append(link.batteryPercent).append("%");
        return s.toString();
    }

    // --- Map ---

    @Override public void onMap(MapData data) {
        overlay.labeler.setData(data);
        if (data.places.isEmpty() && data.roads.isEmpty()) {
            Toast.makeText(this, "The map has no names here", Toast.LENGTH_LONG).show();
        }
    }

    @Override public void onTerrain() { overlay.labeler.setTerrain(store.terrain); }

    @Override public void onMapStatus(String message) {
        mapMessage = message;
        refreshNotice();
    }

    private void refreshNotice() {
        String s = linkMessage != null ? linkMessage : mapMessage;
        notice.setText(s);
        notice.setVisibility(s == null || menu.getVisibility() == View.VISIBLE
                || alignPanel.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE);
    }

    private void saveArea(double lat, double lon, final String name) {
        final AlertDialog wait = new AlertDialog.Builder(this).setTitle("Saving " + name)
                .setMessage("Downloading names and ground heights for about 5 km around. This can take a minute.")
                .setCancelable(false).show();
        store.saveArea(lat, lon, new MapStore.Done() {
            @Override public void done(String error) {
                wait.dismiss();
                say(error == null ? "Saved" : "Not finished", error != null ? error
                        : name + " now works without internet, up to about 4 km from its middle.");
            }
        });
    }

    // --- Choosing a spot ---

    private void chooseSpot(String title, final Spot then) {
        final EditText name = new EditText(this);
        name.setHint("Village, town or street");
        name.setSingleLine(true);
        new AlertDialog.Builder(this).setTitle(title).setView(padded(name))
                .setPositiveButton("Find", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int which) {
                        String q = name.getText().toString().trim();
                        if (!q.isEmpty()) search(q, then);
                    }
                })
                .setNeutralButton("Where I am now", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int which) { findPhone(then); }
                })
                .setNegativeButton("Cancel", null).show();
    }

    private void search(final String q, final Spot then) {
        Toast.makeText(this, "Searching…", Toast.LENGTH_SHORT).show();
        new Thread(new Runnable() {
            @Override public void run() {
                String problem = "Could not search. Check the internet.";
                final List<String> names = new ArrayList<>();
                final List<double[]> spots = new ArrayList<>();
                try {
                    JSONArray found = new JSONArray(MapStore.fetchText(
                            "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q="
                                    + URLEncoder.encode(q, "UTF-8")
                                    + "&accept-language=" + Locale.getDefault().getLanguage()));
                    for (int i = 0; i < found.length(); i++) {
                        JSONObject o = found.getJSONObject(i);
                        names.add(o.getString("display_name"));
                        spots.add(new double[]{o.getDouble("lat"), o.getDouble("lon")});
                    }
                    problem = "No place found with that name.";
                } catch (Exception e) {
                    android.util.Log.w("HomeRoadsDrone", "Search failed", e);
                }
                final String message = problem;
                main.post(new Runnable() {
                    @Override public void run() {
                        if (names.isEmpty()) {
                            say("Not found", message);
                            return;
                        }
                        new AlertDialog.Builder(MainActivity.this).setTitle("Which one?")
                                .setItems(names.toArray(new String[0]), new DialogInterface.OnClickListener() {
                                    @Override public void onClick(DialogInterface d, int i) {
                                        then.at(spots.get(i)[0], spots.get(i)[1], names.get(i).split(",")[0]);
                                    }
                                }).show();
                    }
                });
            }
        }).start();
    }

    private void findPhone(final Spot then) {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            waitingForLocation = then;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_FOR_LOCATION);
            return;
        }
        final LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        Location newest = null;
        final List<String> providers = lm.getProviders(true);
        try {
            for (String p : providers) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (newest == null || l.getTime() > newest.getTime())) newest = l;
            }
            if (newest != null && System.currentTimeMillis() - newest.getTime() < 10 * 60 * 1000) {
                then.at(newest.getLatitude(), newest.getLongitude(), "This area");
                return;
            }
            String use = providers.contains(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER
                    : providers.contains(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER : null;
            if (use == null) {
                say("Location is off", "Switch on Location in the phone's settings, or type a place name.");
                return;
            }
            Toast.makeText(this, "Finding where you are…", Toast.LENGTH_LONG).show();
            final boolean[] finished = {false};
            final LocationListener once = new LocationListener() {
                @Override public void onLocationChanged(Location l) {
                    lm.removeUpdates(this);
                    if (finished[0]) return;
                    finished[0] = true;
                    then.at(l.getLatitude(), l.getLongitude(), "This area");
                }
                @Override public void onStatusChanged(String p, int s, Bundle b) {}
                @Override public void onProviderEnabled(String p) {}
                @Override public void onProviderDisabled(String p) {}
            };
            lm.requestLocationUpdates(use, 0, 0, once, Looper.getMainLooper());
            main.postDelayed(new Runnable() {
                @Override public void run() {
                    if (finished[0]) return;
                    finished[0] = true;
                    lm.removeUpdates(once);
                    say("No location yet", "The phone could not find where it is. Type a place name instead.");
                }
            }, 25000);
        } catch (SecurityException e) {
            say("No permission", "Allow location for this app, or type a place name.");
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        boolean any = false;
        for (int r : results) any |= r == PackageManager.PERMISSION_GRANTED;
        if (code == ASK_FOR_DRONE) {
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                connectDrone();
            } else {
                say("Location is needed", "DJI's software needs the phone's precise location before it connects to a drone.");
            }
        } else if (code == ASK_FOR_STORAGE) {
            if (any) toggleRecording();
        } else if (code == ASK_FOR_LOCATION && waitingForLocation != null) {
            Spot then = waitingForLocation;
            waitingForLocation = null;
            if (any) findPhone(then);
            else say("No permission", "Type a place name instead.");
        }
    }

    // --- App Key ---

    private void askForKey(final boolean thenFly) {
        final EditText key = new EditText(this);
        key.setSingleLine(true);
        key.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        key.setHint("App Key");
        key.setText(prefs.appKey());
        new AlertDialog.Builder(this).setTitle("DJI App Key")
                .setMessage("Paste the App Key from developer.dji.com. It must be made for the package name "
                        + getPackageName() + ". It stays on this phone.")
                .setView(padded(key))
                .setPositiveButton("Save", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int which) {
                        prefs.setAppKey(key.getText().toString().trim());
                        if (thenFly && !prefs.appKey().isEmpty()) startDrone();
                    }
                })
                .setNegativeButton("Cancel", null).show();
    }

    // --- Which names ---

    private void chooseNames() {
        final String[] rows = {"Road names", "Road lines", "English names when the map has them",
                "Towns, villages and areas", "Hospitals and schools", "Temples, sights and parks",
                "Water and peaks", "Stations, banks and fuel", "Food, shops and other"};
        final List<Set<Place.Kind>> groups = new ArrayList<>();
        groups.add(EnumSet.of(Place.Kind.CITY, Place.Kind.TOWN, Place.Kind.VILLAGE, Place.Kind.SUBURB, Place.Kind.HAMLET));
        groups.add(EnumSet.of(Place.Kind.HOSPITAL, Place.Kind.SCHOOL));
        groups.add(EnumSet.of(Place.Kind.WORSHIP, Place.Kind.SIGHT, Place.Kind.PARK));
        groups.add(EnumSet.of(Place.Kind.WATER, Place.Kind.PEAK));
        groups.add(EnumSet.of(Place.Kind.STATION, Place.Kind.BANK, Place.Kind.FUEL));
        groups.add(EnumSet.of(Place.Kind.FOOD, Place.Kind.SHOP, Place.Kind.OTHER));
        final Set<Place.Kind> kinds = prefs.kinds();
        boolean[] on = new boolean[rows.length];
        on[0] = prefs.roadNames();
        on[1] = prefs.roadLines();
        on[2] = prefs.english();
        for (int i = 0; i < groups.size(); i++) on[3 + i] = kinds.containsAll(groups.get(i));
        new AlertDialog.Builder(this).setTitle("Show on the video")
                .setMultiChoiceItems(rows, on, new DialogInterface.OnMultiChoiceClickListener() {
                    @Override public void onClick(DialogInterface d, int i, boolean checked) {
                        if (i == 0) prefs.setRoadNames(checked);
                        else if (i == 1) prefs.setRoadLines(checked);
                        else if (i == 2) prefs.setEnglish(checked);
                        else {
                            if (checked) kinds.addAll(groups.get(i - 3));
                            else kinds.removeAll(groups.get(i - 3));
                            prefs.setKinds(kinds);
                        }
                        applySettings();
                    }
                })
                .setPositiveButton("Done", null).show();
    }

    private void applySettings() {
        overlay.labeler.setShown(prefs.roadNames(), prefs.kinds());
        overlay.labeler.setEnglish(prefs.english());
        overlay.lines = prefs.roadLines();
        overlay.focal = prefs.focal();
        overlay.yawTrim = prefs.yawTrim();
        overlay.pitchTrim = prefs.pitchTrim();
        videoDelay = prefs.videoDelay();
    }

    // --- Aligning the names with the video ---

    private View buildAlignPanel() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setBackground(pill(0xD6101820));
        panel.setPadding(dp(14), dp(8), dp(14), dp(4));
        alignInfo = label(14);
        alignInfo.setGravity(Gravity.CENTER);
        panel.addView(alignInfo);
        LinearLayout row = new LinearLayout(this);
        row.addView(button("Wide", new Runnable() { @Override public void run() { align(0, 0, Lens.MAVIC_2_PRO_WIDE / overlay.focal, 0); } }));
        row.addView(button("HQ video", new Runnable() { @Override public void run() { align(0, 0, Lens.MAVIC_2_PRO_HQ / overlay.focal, 0); } }));
        row.addView(button("Zoom −", new Runnable() { @Override public void run() { align(0, 0, 1 / 1.01, 0); } }));
        row.addView(button("Zoom +", new Runnable() { @Override public void run() { align(0, 0, 1.01, 0); } }));
        row.addView(button("Earlier", new Runnable() { @Override public void run() { align(0, 0, 1, -50); } }));
        row.addView(button("Later", new Runnable() { @Override public void run() { align(0, 0, 1, 50); } }));
        row.addView(button("Reset", new Runnable() {
            @Override public void run() {
                prefs.setAlignment(0, 0, (float) Lens.MAVIC_2_PRO_WIDE, 200);
                applySettings();
                align(0, 0, 1, 0);
            }
        }));
        row.addView(button("Done", new Runnable() { @Override public void run() { closeAlign(); } }));
        panel.addView(row);
        return panel;
    }

    private void openAlign() {
        alignPanel.setVisibility(View.VISIBLE);
        overlay.lines = true;
        overlay.drag = new OverlayView.DragListener() {
            @Override public void onDrag(float dx, float dy) {
                double degrees = Math.toDegrees(1 / overlay.focal);
                align(-dx * degrees, dy * degrees, 1, 0);
            }
        };
        align(0, 0, 1, 0);
        refreshNotice();
    }

    private void closeAlign() {
        alignPanel.setVisibility(View.GONE);
        overlay.drag = null;
        applySettings();
        refreshNotice();
    }

    private void align(double yaw, double pitch, double zoom, int delay) {
        float y = (float) Math.max(-60, Math.min(60, prefs.yawTrim() + yaw));
        float p = (float) Math.max(-20, Math.min(20, prefs.pitchTrim() + pitch));
        float f = (float) Math.max(0.4, Math.min(4, prefs.focal() * zoom));
        int d = Math.max(0, Math.min(1000, prefs.videoDelay() + delay));
        prefs.setAlignment(y, p, f, d);
        applySettings();
        overlay.lines = true;
        alignInfo.setText(String.format(Locale.ROOT, "Drag the yellow road lines onto the real roads. "
                + "Turn %.1f°, tilt %.1f°, zoom %.2f, video delay %d ms", y, p, f, d));
    }

    // --- Small helpers ---

    private void say(String title, String message) {
        if (!isFinishing()) {
            new AlertDialog.Builder(this).setTitle(title).setMessage(message).setPositiveButton("OK", null).show();
        }
    }

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private static FrameLayout.LayoutParams fill() { return new FrameLayout.LayoutParams(-1, -1); }

    private FrameLayout.LayoutParams at(int gravity, int side, int edge) {
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-2, -2, gravity);
        p.setMargins(dp(side), dp(edge), dp(side), dp(edge));
        return p;
    }

    private TextView label(int sp) {
        TextView t = new TextView(this);
        t.setTextSize(sp);
        t.setTextColor(Color.WHITE);
        return t;
    }

    private Button button(String text, final Runnable action) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setPadding(dp(14), 0, dp(14), 0);
        b.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { action.run(); }
        });
        return b;
    }

    private View padded(View v) {
        FrameLayout f = new FrameLayout(this);
        f.setPadding(dp(22), dp(6), dp(22), 0);
        f.addView(v);
        return f;
    }

    private GradientDrawable pill(int colour) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(colour);
        d.setCornerRadius(dp(14));
        return d;
    }
}
