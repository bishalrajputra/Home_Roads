package com.homeroads.dronear;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import com.homeroads.dronear.core.MapData;
import com.homeroads.dronear.core.Overpass;
import com.homeroads.dronear.core.TerrainTiles;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Loads names and ground heights for where the drone is, and keeps them on the phone. */
final class MapStore {
    interface Listener {
        void onMap(MapData data);
        void onTerrain();
        /** Null clears the message. */
        void onMapStatus(String message);
    }

    interface Done {
        /** Error is null when it worked. */
        void done(String error);
    }

    private static final String TAG = "HomeRoadsDrone";
    // No personal details: these services only ask that an app names itself.
    static final String USER_AGENT = "HomeRoadsDrone/0.1 (Android)";
    private static final String[] SERVERS = {
            "https://overpass-api.de/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter"};
    private static final String HEIGHTS = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png";
    private static final double HEIGHT_RADIUS = 6000;
    private static final int KEEP_AUTO_MAPS = 40;
    private static final long RETRY_MS = 20000;

    private final File maps;
    private final File heights;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    final TerrainTiles terrain = new TerrainTiles();

    // The map on screen. Main thread only.
    private boolean loaded;
    private double midLat, midLon;
    private int radius;
    private boolean busy;
    private long nextTry;

    MapStore(Context context, Listener listener) {
        this.listener = listener;
        maps = new File(context.getFilesDir(), "maps");
        heights = new File(context.getFilesDir(), "heights");
        maps.mkdirs();
        heights.mkdirs();
    }

    void close() {
        worker.shutdownNow();
        main.removeCallbacksAndMessages(null);
    }

    /** Call often with the drone's position. Loads a new map only when the current one runs out. */
    void moveTo(final double lat, final double lon) {
        if (busy || (loaded && Overpass.covers(midLat, midLon, radius, lat, lon))) return;
        if (SystemClock.uptimeMillis() < nextTry) return;
        busy = true;
        listener.onMapStatus("Loading place names…");
        worker.execute(new Runnable() {
            @Override public void run() { load(lat, lon); }
        });
    }

    private void load(double lat, double lon) {
        try {
            MapFile file = findSaved(lat, lon);
            MapData data = null;
            if (file != null) {
                try {
                    data = read(file.file);
                } catch (IOException | RuntimeException damaged) {
                    Log.w(TAG, "Dropping a damaged map", damaged);
                    file.file.delete();
                }
            }
            if (data == null) {
                file = MapFile.at(maps, lat, lon, Overpass.NEAR_RADIUS);
                download(file);
                data = read(file.file);
                dropOldMaps();
            }
            final MapFile shown = file;
            final MapData result = data;
            main.post(new Runnable() {
                @Override public void run() {
                    busy = false;
                    loaded = true;
                    midLat = shown.lat;
                    midLon = shown.lon;
                    radius = shown.radius;
                    listener.onMapStatus(null);
                    listener.onMap(result);
                }
            });
            // Names already show; heights only make them sit better, so they come second.
            loadHeights(shown.lat, shown.lon);
        } catch (IOException | RuntimeException e) {
            Log.w(TAG, "Map did not load", e);
            main.post(new Runnable() {
                @Override public void run() {
                    busy = false;
                    nextTry = SystemClock.uptimeMillis() + RETRY_MS;
                    listener.onMapStatus("No place names: check the internet. Trying again soon.");
                }
            });
        }
    }

    /** Downloads a bigger area once, to use later without internet. */
    void saveArea(final double lat, final double lon, final Done done) {
        worker.execute(new Runnable() {
            @Override public void run() {
                String error = null;
                try {
                    MapFile file = MapFile.at(maps, lat, lon, Overpass.SAVED_RADIUS);
                    download(file);
                    if (!loadHeights(file.lat, file.lon)) {
                        error = "The names are saved, but not all ground heights. Try once more.";
                    }
                } catch (IOException | RuntimeException e) {
                    Log.w(TAG, "Area not saved", e);
                    error = "Could not download this area. Check the internet and try again.";
                }
                final String result = error;
                main.post(new Runnable() {
                    @Override public void run() { done.done(result); }
                });
            }
        });
    }

    // --- Files ---

    private static final class MapFile {
        File file;
        double lat, lon;
        int radius;

        static MapFile at(File dir, double lat, double lon, int radius) {
            MapFile m = new MapFile();
            m.lat = Overpass.snap(lat);
            m.lon = Overpass.snap(lon);
            m.radius = radius;
            m.file = new File(dir, String.format(Locale.ROOT, "%.4f_%.4f_%d.json", m.lat, m.lon, radius));
            return m;
        }

        static MapFile from(File f) {
            String[] parts = f.getName().replace(".json", "").split("_");
            if (parts.length != 3) return null;
            try {
                MapFile m = new MapFile();
                m.file = f;
                m.lat = Double.parseDouble(parts[0]);
                m.lon = Double.parseDouble(parts[1]);
                m.radius = Integer.parseInt(parts[2]);
                return m;
            } catch (NumberFormatException e) {
                return null;
            }
        }
    }

    private MapFile findSaved(double lat, double lon) {
        File[] files = maps.listFiles();
        MapFile best = null;
        if (files != null) {
            for (File f : files) {
                MapFile m = MapFile.from(f);
                if (m == null || !Overpass.covers(m.lat, m.lon, m.radius, lat, lon)) continue;
                if (best == null || m.radius > best.radius) best = m;
            }
        }
        return best;
    }

    private static MapData read(File f) throws IOException {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(new FileInputStream(f), "UTF-8"))) {
            return Overpass.parse(in);
        }
    }

    /** Areas the person saved on purpose are never removed. */
    private void dropOldMaps() {
        File[] files = maps.listFiles();
        if (files == null || files.length <= KEEP_AUTO_MAPS) return;
        Arrays.sort(files, new Comparator<File>() {
            @Override public int compare(File a, File b) {
                return Long.compare(b.lastModified(), a.lastModified());
            }
        });
        int kept = 0;
        for (File f : files) {
            MapFile m = MapFile.from(f);
            if (m != null && m.radius == Overpass.NEAR_RADIUS && ++kept > KEEP_AUTO_MAPS) f.delete();
        }
    }

    // --- Network ---

    private static void download(MapFile target) throws IOException {
        byte[] body = ("data=" + URLEncoder.encode(
                Overpass.query(target.lat, target.lon, target.radius), "UTF-8")).getBytes("UTF-8");
        IOException last = null;
        for (String server : SERVERS) {
            File part = new File(target.file.getPath() + ".part");
            try {
                fetch(server, body, part);
                read(part); // Throws when the server sent an error instead of a map.
                if (!part.renameTo(target.file)) throw new IOException("Could not store the map");
                return;
            } catch (IOException | RuntimeException e) {
                part.delete();
                last = e instanceof IOException ? (IOException) e : new IOException(e);
            }
        }
        throw last;
    }

    /** Returns false when some tiles could not be loaded. */
    private boolean loadHeights(double lat, double lon) {
        boolean all = true;
        boolean added = false;
        List<int[]> tiles = TerrainTiles.tilesAround(lat, lon, HEIGHT_RADIUS);
        for (int[] t : tiles) {
            if (terrain.has(t[0], t[1])) continue;
            File f = new File(heights, TerrainTiles.ZOOM + "_" + t[0] + "_" + t[1] + ".png");
            try {
                if (!f.exists()) {
                    File part = new File(f.getPath() + ".part");
                    fetch(String.format(Locale.ROOT, HEIGHTS, TerrainTiles.ZOOM, t[0], t[1]), null, part);
                    if (!part.renameTo(f)) throw new IOException("Could not store heights");
                }
                BitmapFactory.Options exact = new BitmapFactory.Options();
                exact.inPremultiplied = false;
                exact.inScaled = false;
                Bitmap b = BitmapFactory.decodeFile(f.getPath(), exact);
                if (b == null || b.getWidth() != TerrainTiles.SIZE || b.getHeight() != TerrainTiles.SIZE) {
                    f.delete();
                    throw new IOException("Bad height tile");
                }
                int[] argb = new int[TerrainTiles.SIZE * TerrainTiles.SIZE];
                b.getPixels(argb, 0, TerrainTiles.SIZE, 0, 0, TerrainTiles.SIZE, TerrainTiles.SIZE);
                b.recycle();
                terrain.put(t[0], t[1], argb);
                added = true;
            } catch (IOException e) {
                Log.w(TAG, "Heights did not load", e);
                all = false;
            }
        }
        if (added) {
            main.post(new Runnable() {
                @Override public void run() { listener.onTerrain(); }
            });
        }
        return all;
    }

    /** Body null means GET. */
    private static void fetch(String url, byte[] body, File to) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(75000);
            c.setRequestProperty("User-Agent", USER_AGENT);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                c.getOutputStream().write(body);
            }
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(to)) {
                copy(in, out);
            }
        } finally {
            c.disconnect();
        }
    }

    static String fetchText(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setRequestProperty("User-Agent", USER_AGENT);
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                copy(in, out);
            }
            return out.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private static void copy(InputStream in, java.io.OutputStream out) throws IOException {
        byte[] buffer = new byte[16384];
        int n;
        while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
    }
}
