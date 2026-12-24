package com.homeroads.dronear.core;

/** Where the camera is and which way it looks at one moment. */
public final class Pose {
    public final long timeMs;
    public final double lat;
    public final double lon;
    /** Metres above the take-off point (what DJI reports), not above sea level. */
    public final double height;
    /** Degrees clockwise from true north. */
    public final double yaw;
    /** Degrees; 0 is level, -90 is straight down. */
    public final double pitch;
    /** Degrees; positive tilts the camera to its right. */
    public final double roll;

    public Pose(long timeMs, double lat, double lon, double height,
                double yaw, double pitch, double roll) {
        this.timeMs = timeMs;
        this.lat = lat;
        this.lon = lon;
        this.height = height;
        this.yaw = yaw;
        this.pitch = pitch;
        this.roll = roll;
    }

    public Pose turned(double extraYaw, double extraPitch) {
        return new Pose(timeMs, lat, lon, height, yaw + extraYaw, pitch + extraPitch, roll);
    }
}
