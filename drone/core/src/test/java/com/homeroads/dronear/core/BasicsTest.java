package com.homeroads.dronear.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.Arrays;
import java.util.List;

public class BasicsTest {
    @Test public void metresAndDegreesRoundTrip() {
        double lat = 28.2096, lon = 83.9856;
        double lat2 = Geo.latAt(lat, 700), lon2 = Geo.lonAt(lat, lon, -400);
        assertEquals(700, Geo.north(lat, lat2), 1e-6);
        assertEquals(-400, Geo.east(lat, lon, lon2), 1e-6);
        // One degree of latitude is 111.2 km.
        assertEquals(111195, Geo.distance(10, 20, 11, 20), 1);
        assertEquals(222.4, Geo.distance(0, 179.999, 0, -179.999), 0.1);
    }

    @Test public void posesBlendTheShortWayRoundNorth() {
        PoseBuffer b = new PoseBuffer();
        b.add(new Pose(1000, 10, 20, 50, 350, -20, 0));
        b.add(new Pose(1100, 10.001, 20, 60, 10, -30, 0));
        Pose mid = b.at(1050);
        assertEquals(0, Geo.wrap180(mid.yaw), 1e-9);
        assertEquals(55, mid.height, 1e-9);
        assertEquals(-25, mid.pitch, 1e-9);
        assertEquals(350, b.at(500).yaw, 0);
        assertEquals(10, b.at(9000).yaw, 0);
    }

    @Test public void oldPosesAreDropped() {
        PoseBuffer b = new PoseBuffer();
        b.add(new Pose(0, 0, 0, 1, 0, 0, 0));
        b.add(new Pose(10000, 0, 0, 2, 0, 0, 0));
        b.add(new Pose(9000, 0, 0, 3, 0, 0, 0));
        assertEquals(2, b.at(0).height, 0);
    }

    @Test public void terrainTilesDecodeAndBlend() {
        TerrainTiles t = new TerrainTiles();
        double lat = 28.2096, lon = 83.9856;
        assertTrue(Double.isNaN(t.heightAt(lat, lon)));
        // 32768 + 822 metres is red 131, green 54.
        int[] flat = new int[256 * 256];
        Arrays.fill(flat, 0xFF000000 | 131 << 16 | 54 << 8);
        List<int[]> need = TerrainTiles.tilesAround(lat, lon, 3000);
        assertFalse(need.isEmpty());
        for (int[] xy : need) t.put(xy[0], xy[1], flat);
        assertEquals(822, t.heightAt(lat, lon), 1e-6);
        assertEquals(822, t.heightAt(Geo.latAt(lat, 2900), Geo.lonAt(lat, lon, -2900)), 1e-6);
    }

    @Test public void demoFlightKeepsItsTargetInView() {
        DemoFlight f = new DemoFlight(28.2, 83.98);
        for (int s = 0; s < 300; s += 5) {
            Pose p = f.at(s, s * 1000L);
            Projector v = new Projector(p, Lens.MAVIC_2_PRO_WIDE, 1920, 1080);
            double e = Geo.east(p.lat, p.lon, 83.98), n = Geo.north(p.lat, 28.2);
            double d = v.depth(e, n, -p.height);
            assertTrue(d > 0);
            assertTrue(Math.abs(v.x(e, n, -p.height, d) - 960) < 960);
        }
    }

    @Test public void cameraYawFallsBackToTheDroneWhenTheGimbalMakesNoSense() {
        assertEquals(-175, Geo.cameraYaw(185, 170, 0), 1e-9);
        assertEquals(125, Geo.cameraYaw(5, 120, 5), 1e-9);
    }
}
