package com.homeroads.dronear.core;

/** Small-area map maths: turning latitude and longitude into metres and back. */
public final class Geo {
    public static final double EARTH_RADIUS = 6371008.8;
    private static final double METRES_PER_DEGREE = Math.PI * EARTH_RADIUS / 180.0;

    private Geo() {}

    public static double east(double lat0, double lon0, double lon) {
        return wrap180(lon - lon0) * METRES_PER_DEGREE * Math.cos(Math.toRadians(lat0));
    }

    public static double north(double lat0, double lat) {
        return (lat - lat0) * METRES_PER_DEGREE;
    }

    public static double latAt(double lat0, double northMetres) {
        return lat0 + northMetres / METRES_PER_DEGREE;
    }

    public static double lonAt(double lat0, double lon0, double eastMetres) {
        return wrap180(lon0 + eastMetres / (METRES_PER_DEGREE * Math.cos(Math.toRadians(lat0))));
    }

    public static double distance(double lat1, double lon1, double lat2, double lon2) {
        double mid = (lat1 + lat2) / 2;
        return Math.hypot(east(mid, lon1, lon2), north(lat1, lat2));
    }

    /** How far the round Earth drops below a flat plane at this distance. */
    public static double curvatureDrop(double distance) {
        return distance * distance / (2 * EARTH_RADIUS);
    }

    /** Brings any angle into -180 (inclusive) to 180 (exclusive). */
    public static double wrap180(double degrees) {
        double d = (degrees + 180) % 360;
        return (d < 0 ? d + 360 : d) - 180;
    }

    /**
     * The way the camera faces. DJI reports the gimbal's own heading from north, and on the Mavic 2
     * the camera stays close to the drone's nose, so a reading far from it is not to be trusted.
     */
    public static double cameraYaw(double gimbalYaw, double droneYaw, double gimbalFromNose) {
        return Math.abs(wrap180(gimbalYaw - droneYaw)) <= 80
                ? wrap180(gimbalYaw) : wrap180(droneYaw + gimbalFromNose);
    }
}
