package com.homeroads.dronear.core;

import java.util.ArrayDeque;
import java.util.Iterator;

/**
 * Keeps the last few seconds of poses. The drone reports about ten times a second and the video
 * arrives late, so the overlay asks for the pose at a slightly earlier time, blended between reports.
 */
public final class PoseBuffer {
    private static final long KEEP_MS = 3000;
    private final ArrayDeque<Pose> poses = new ArrayDeque<>();

    public synchronized void add(Pose pose) {
        Pose last = poses.peekLast();
        if (last != null && pose.timeMs <= last.timeMs) {
            if (pose.timeMs < last.timeMs) return;
            poses.pollLast();
        }
        poses.addLast(pose);
        while (poses.peekFirst().timeMs < pose.timeMs - KEEP_MS) poses.pollFirst();
    }

    public synchronized void clear() {
        poses.clear();
    }

    public synchronized Pose latest() {
        return poses.peekLast();
    }

    /** The pose at this time, or the nearest one when the time is outside what is stored. */
    public synchronized Pose at(long timeMs) {
        Pose before = null;
        for (Iterator<Pose> it = poses.iterator(); it.hasNext(); ) {
            Pose p = it.next();
            if (p.timeMs >= timeMs) {
                return before == null ? p : blend(before, p, timeMs);
            }
            before = p;
        }
        return before;
    }

    private static Pose blend(Pose a, Pose b, long timeMs) {
        double t = (timeMs - a.timeMs) / (double) (b.timeMs - a.timeMs);
        return new Pose(timeMs,
                mix(a.lat, b.lat, t),
                a.lon + Geo.wrap180(b.lon - a.lon) * t,
                mix(a.height, b.height, t),
                a.yaw + Geo.wrap180(b.yaw - a.yaw) * t,
                mix(a.pitch, b.pitch, t),
                mix(a.roll, b.roll, t));
    }

    private static double mix(double a, double b, double t) {
        return a + (b - a) * t;
    }
}
