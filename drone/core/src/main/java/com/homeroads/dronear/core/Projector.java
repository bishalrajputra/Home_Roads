package com.homeroads.dronear.core;

/** Turns a point on the ground into a position in the picture, for one pose. */
public final class Projector {
    /** Anything nearer than this in front of the camera is not drawn. */
    public static final double NEAR = 2.0;

    public final double width;
    public final double height;
    private final double focalPx;
    // Camera axes in east, north, up.
    private final double fe, fn, fu;
    private final double re, rn, ru;
    private final double ue, un, uu;

    public Projector(Pose pose, double focal, double width, double height) {
        this.width = width;
        this.height = height;
        this.focalPx = focal * width;
        double y = Math.toRadians(pose.yaw);
        double p = Math.toRadians(pose.pitch);
        double r = Math.toRadians(pose.roll);
        double sy = Math.sin(y), cy = Math.cos(y), sp = Math.sin(p), cp = Math.cos(p);
        double sr = Math.sin(r), cr = Math.cos(r);
        fe = sy * cp;
        fn = cy * cp;
        fu = sp;
        // Right and up before roll.
        double r0e = cy, r0n = -sy;
        double u0e = -sy * sp, u0n = -cy * sp, u0u = cp;
        re = r0e * cr - u0e * sr;
        rn = r0n * cr - u0n * sr;
        ru = -u0u * sr;
        ue = u0e * cr + r0e * sr;
        un = u0n * cr + r0n * sr;
        uu = u0u * cr;
    }

    /** Distance in front of the camera, along the way it looks. The offsets are from the camera. */
    public double depth(double east, double north, double up) {
        return east * fe + north * fn + up * fu;
    }

    /** Only meaningful when {@link #depth} is positive. */
    public double x(double east, double north, double up, double depth) {
        return width / 2 + focalPx * (east * re + north * rn + up * ru) / depth;
    }

    public double y(double east, double north, double up, double depth) {
        return height / 2 - focalPx * (east * ue + north * un + up * uu) / depth;
    }
}
