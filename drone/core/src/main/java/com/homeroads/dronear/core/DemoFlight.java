package com.homeroads.dronear.core;

/** A made-up slow circle around a spot, so the names can be tried without a drone. */
public final class DemoFlight {
    private static final double RADIUS = 260;
    private static final double SECONDS_PER_CIRCLE = 150;

    private final double lat;
    private final double lon;

    public DemoFlight(double lat, double lon) {
        this.lat = lat;
        this.lon = lon;
    }

    public Pose at(double seconds, long timeMs) {
        double turn = seconds / SECONDS_PER_CIRCLE * 360;
        double a = Math.toRadians(turn);
        double east = Math.sin(a) * RADIUS, north = Math.cos(a) * RADIUS;
        double height = 95 + 25 * Math.sin(seconds / 23);
        double pitch = -24 + 9 * Math.sin(seconds / 17);
        return new Pose(timeMs, Geo.latAt(lat, north), Geo.lonAt(lat, lon, east), height,
                Geo.wrap180(turn + 180 + 20 * Math.sin(seconds / 11)), pitch, 0);
    }
}
