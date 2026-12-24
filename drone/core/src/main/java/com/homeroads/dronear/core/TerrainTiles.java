package com.homeroads.dronear.core;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Ground height from "Terrarium" picture tiles, where a pixel's colour stores its height. */
public final class TerrainTiles implements Terrain {
    public static final int ZOOM = 12;
    public static final int SIZE = 256;
    private static final int MAX_TILES = 64;

    private final Map<Long, short[]> tiles = new ConcurrentHashMap<>();

    /** Tile numbers as {x, y}, covering a square around the spot. */
    public static List<int[]> tilesAround(double lat, double lon, double radius) {
        int x0 = (int) Math.floor(tileX(Geo.lonAt(lat, lon, -radius)));
        int x1 = (int) Math.floor(tileX(Geo.lonAt(lat, lon, radius)));
        int y0 = (int) Math.floor(tileY(Geo.latAt(lat, radius)));
        int y1 = (int) Math.floor(tileY(Geo.latAt(lat, -radius)));
        int n = 1 << ZOOM;
        if (x1 < x0) x1 += n;
        List<int[]> out = new ArrayList<>();
        for (int x = x0; x <= x1; x++) {
            for (int y = Math.max(0, y0); y <= Math.min(n - 1, y1); y++) out.add(new int[]{x % n, y});
        }
        return out;
    }

    public boolean has(int x, int y) {
        return tiles.containsKey(key(x, y));
    }

    /** Pixels are 0xAARRGGBB, row by row. */
    public void put(int x, int y, int[] argb) {
        if (argb.length != SIZE * SIZE) throw new IllegalArgumentException("Bad tile size");
        if (tiles.size() >= MAX_TILES) tiles.clear();
        short[] metres = new short[argb.length];
        for (int i = 0; i < argb.length; i++) metres[i] = (short) Math.round(decode(argb[i]));
        tiles.put(key(x, y), metres);
    }

    static double decode(int argb) {
        return ((argb >> 16) & 255) * 256.0 + ((argb >> 8) & 255) + (argb & 255) / 256.0 - 32768;
    }

    @Override
    public double heightAt(double lat, double lon) {
        double px = tileX(lon) * SIZE - 0.5;
        double py = tileY(lat) * SIZE - 0.5;
        int x = (int) Math.floor(px), y = (int) Math.floor(py);
        double tx = px - x, ty = py - y;
        double top = pixel(x, y) * (1 - tx) + pixel(x + 1, y) * tx;
        double bottom = pixel(x, y + 1) * (1 - tx) + pixel(x + 1, y + 1) * tx;
        return top * (1 - ty) + bottom * ty;
    }

    private double pixel(int x, int y) {
        int world = SIZE << ZOOM;
        x = Math.floorMod(x, world);
        if (y < 0 || y >= world) return Double.NaN;
        short[] t = tiles.get(key(x / SIZE, y / SIZE));
        return t == null ? Double.NaN : t[(y % SIZE) * SIZE + x % SIZE];
    }

    static double tileX(double lon) {
        return (lon + 180) / 360 * (1 << ZOOM);
    }

    static double tileY(double lat) {
        double r = Math.toRadians(Math.max(-85.05, Math.min(85.05, lat)));
        return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * (1 << ZOOM);
    }

    private static long key(int x, int y) {
        return ((long) x << 32) | y;
    }
}
