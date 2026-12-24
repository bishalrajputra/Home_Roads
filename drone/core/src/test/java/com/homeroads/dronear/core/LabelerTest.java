package com.homeroads.dronear.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;

public class LabelerTest {
    private static final double LAT = 28.2, LON = 83.98;
    private static final double F = Lens.MAVIC_2_PRO_WIDE;
    private static final Labeler.Measure MEASURE = new Labeler.Measure() {
        @Override public double width(String text, boolean road) {
            return text.length() * 14;
        }
    };

    private static Place place(long id, Place.Kind kind, String name, double east, double north) {
        return new Place(id, kind, name, null, Geo.latAt(LAT, north), Geo.lonAt(LAT, LON, east));
    }

    private static Road road(String name, int rank, double... eastNorth) {
        double[] lat = new double[eastNorth.length / 2], lon = new double[lat.length];
        for (int i = 0; i < lat.length; i++) {
            lon[i] = Geo.lonAt(LAT, LON, eastNorth[2 * i]);
            lat[i] = Geo.latAt(LAT, eastNorth[2 * i + 1]);
        }
        return new Road(1, rank, name, null, lat, lon);
    }

    private static Labeler with(List<Place> places, List<Road> roads) {
        Labeler l = new Labeler();
        l.setData(new MapData(places, roads));
        l.setTakeoff(LAT, LON);
        return l;
    }

    private static List<Label> run(Labeler l, Pose p) {
        return l.labels(p, F, 1920, 1080, 2, MEASURE);
    }

    private static Pose pose(double height, double yaw, double pitch) {
        return new Pose(0, LAT, LON, height, yaw, pitch, 0);
    }

    private static Label find(List<Label> labels, String text) {
        for (Label l : labels) if (l.text.equals(text)) return l;
        return null;
    }

    @Test public void aPlaceSitsWhereTheCameraSeesIt() {
        Labeler l = with(Arrays.asList(place(1, Place.Kind.HOSPITAL, "Ahead", 0, 100),
                place(2, Place.Kind.HOSPITAL, "Behind", 0, -100)), Collections.<Road>emptyList());
        List<Label> out = run(l, pose(100, 0, -45));
        assertEquals(1, out.size());
        assertEquals(960, out.get(0).x, 0.5);
        assertEquals(540, out.get(0).y, 0.5);
        assertTrue(out.get(0).textY < out.get(0).y);
    }

    @Test public void labelsNeverOverlapAndTheImportantOneWins() {
        List<Place> crowd = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            crowd.add(place(i, Place.Kind.SHOP, "Shop number " + i, (i % 20) * 8 - 80, 60 + i / 20 * 8));
        }
        crowd.add(place(999, Place.Kind.HOSPITAL, "Hospital", 0, 100));
        List<Label> out = run(with(crowd, Collections.<Road>emptyList()), pose(100, 0, -45));
        assertNotNull(find(out, "Hospital"));
        assertTrue(out.size() > 5);
        for (int i = 0; i < out.size(); i++) {
            for (int j = 0; j < i; j++) {
                Label a = out.get(i), b = out.get(j);
                assertTrue(Math.abs(a.textX - b.textX) >= (a.textWidth + b.textWidth) / 2 - 1
                        || Math.abs(a.textY - b.textY) >= 43);
            }
        }
    }

    @Test public void aRoadInManyPiecesGetsOneNameAlongIt() {
        Labeler l = with(Collections.<Place>emptyList(), Arrays.asList(
                road("Ring Road", 2, -300, 100, 0, 100), road("Ring Road", 2, 0, 100, 300, 100),
                road("Up Street", 5, 40, 50, 40, 400)));
        List<Label> out = run(l, pose(100, 0, -90 + 40));
        assertEquals(2, out.size());
        assertEquals(0, find(out, "Ring Road").angle, 0.5);
        double up = Math.abs(find(out, "Up Street").angle);
        assertTrue("angle " + up, up > 45 && up <= 90);
    }

    @Test public void aRoadNameStaysPutWhileTheDroneCreepsForward() {
        Labeler l = with(Collections.<Place>emptyList(),
                Collections.singletonList(road("Long Road", 2, 0, 0, 0, 3000)));
        List<Label> first = run(l, pose(80, 0, -30));
        double ground = first.get(0).distance;
        for (int i = 1; i <= 10; i++) {
            Pose p = new Pose(0, Geo.latAt(LAT, i), LON, 80, 0, -30, 0);
            assertEquals(ground - i, run(l, p).get(0).distance, 0.1);
        }
    }

    @Test public void groundBelowTheTakeoffPointLowersTheLabel() {
        Labeler l = with(Collections.singletonList(place(1, Place.Kind.VILLAGE, "Valley", 0, 400)),
                Collections.<Road>emptyList());
        float flat = run(l, pose(100, 0, -20)).get(0).y;
        l.setTerrain(new Terrain() {
            @Override public double heightAt(double lat, double lon) {
                return 1000 - Math.max(0, Geo.north(LAT, lat)) * 0.25;
            }
        });
        Label low = run(l, pose(100, 0, -20)).get(0);
        assertTrue(low.y > flat + 100);
    }

    @Test public void aHillHidesWhatIsBehindIt() {
        Labeler l = with(Arrays.asList(place(1, Place.Kind.VILLAGE, "Near", 0, 300),
                place(2, Place.Kind.VILLAGE, "Hidden", 200, 2000)), Collections.<Road>emptyList());
        assertEquals(2, run(l, pose(100, 0, -5)).size());
        l.setTerrain(new Terrain() {
            @Override public double heightAt(double lat, double lon) {
                double north = Geo.north(LAT, lat);
                return north > 800 && north < 1200 ? 700 : 500;
            }
        });
        List<Label> out = run(l, pose(100, 0, -5));
        assertNotNull(find(out, "Near"));
        assertNull(find(out, "Hidden"));
    }

    @Test public void switchedOffKindsDisappear() {
        Labeler l = with(Collections.singletonList(place(1, Place.Kind.SHOP, "Shop", 0, 100)),
                Collections.singletonList(road("Road", 3, -100, 100, 100, 100)));
        l.setShown(false, EnumSet.noneOf(Place.Kind.class));
        assertTrue(run(l, pose(100, 0, -45)).isEmpty());
        l.setShown(true, EnumSet.of(Place.Kind.SHOP));
        assertFalse(run(l, pose(100, 0, -45)).isEmpty());
    }

    @Test public void roadLinesStopAtTheCamera() {
        Labeler l = with(Collections.<Place>emptyList(),
                Collections.singletonList(road("Through", 1, 0, -500, 0, 500)));
        final List<Float> ys = new ArrayList<>();
        l.roadLines(pose(50, 0, -30), F, 1920, 1080, new Labeler.LineSink() {
            @Override public void line(float x1, float y1, float x2, float y2, int rank) {
                assertEquals(960, x1, 0.5);
                assertEquals(960, x2, 0.5);
                ys.add(y1);
                ys.add(y2);
            }
        });
        assertEquals(2, ys.size());
        assertTrue("runs off the bottom", ys.get(0) > 1080);
    }

    @Test public void roadNamesAreNeverCutByTheEdge() {
        List<Road> grid = new ArrayList<>();
        for (int i = -8; i <= 8; i++) {
            grid.add(road("North and South Street " + i, 5, i * 60, -500, i * 60 + 30, 700));
            grid.add(road("East and West Street " + i, 5, -500, i * 60, 500, i * 60 + 30));
        }
        Labeler l = with(Collections.<Place>emptyList(), grid);
        int seen = 0;
        for (int yaw = 0; yaw < 360; yaw += 15) {
            for (Label r : run(l, pose(90, yaw, -45))) {
                double a = Math.toRadians(r.angle);
                double x = Math.abs(Math.cos(a)) * r.textWidth / 2, y = Math.abs(Math.sin(a)) * r.textWidth / 2;
                assertTrue(r.textX - x >= -1 && r.textX + x <= 1921 && r.textY - y >= -1 && r.textY + y <= 1081);
                seen++;
            }
        }
        assertTrue(seen > 50);
    }
}
