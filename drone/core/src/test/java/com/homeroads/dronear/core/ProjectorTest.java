package com.homeroads.dronear.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ProjectorTest {
    private static final double W = 1920, H = 1080, F = Lens.MAVIC_2_PRO_WIDE;

    private static double[] see(double yaw, double pitch, double roll, double e, double n, double u) {
        Projector p = new Projector(new Pose(0, 0, 0, 0, yaw, pitch, roll), F, W, H);
        double d = p.depth(e, n, u);
        return new double[]{p.x(e, n, u, d), p.y(e, n, u, d), d};
    }

    private static void centred(double[] s) {
        assertEquals(W / 2, s[0], 1e-6);
        assertEquals(H / 2, s[1], 1e-6);
        assertTrue(s[2] > 0);
    }

    @Test public void looksWhereItPoints() {
        centred(see(0, 0, 0, 0, 100, 0));
        centred(see(90, 0, 0, 100, 0, 0));
        centred(see(180, -45, 0, 0, -100, -100));
        centred(see(37, -90, 0, 0, 0, -100));
    }

    @Test public void rightIsRightAndUpIsUp() {
        double[] right = see(0, 0, 0, 10, 100, 0);
        assertEquals(W / 2 + F * W * 0.1, right[0], 1e-6);
        assertTrue(see(0, 0, 0, 0, 100, 10)[1] < H / 2);
        assertTrue(see(90, 0, 0, 100, -10, 0)[0] > W / 2);
        assertTrue(see(0, 0, 0, 0, -100, 0)[2] < 0);
    }

    @Test public void lookingStraightDownKeepsHeadingAtTheTop() {
        // Facing east and looking down, a spot further east is towards the top of the picture.
        double[] s = see(90, -90, 0, 10, 0, -100);
        assertEquals(W / 2, s[0], 1e-6);
        assertEquals(H / 2 - F * W * 0.1, s[1], 1e-6);
    }

    @Test public void rollingRightLiftsThingsOnTheRight() {
        assertTrue(see(0, 0, 10, 10, 100, 0)[1] < H / 2);
    }

    @Test public void wideLensSeesAbout65DegreesAcross() {
        double half = Math.toRadians(32.7);
        double x = see(0, 0, 0, Math.sin(half) * 100, Math.cos(half) * 100, 0)[0];
        assertEquals(W, x, 5);
    }
}
