package com.homeroads.dronear.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Decides which names appear on the picture and where. Not thread safe: use it from one thread.
 */
public final class Labeler {
    /** Text width in pixels. */
    public interface Measure {
        double width(String text, boolean road);
    }

    /** Receives road lines, in pixels. */
    public interface LineSink {
        void line(float x1, float y1, float x2, float y2, int rank);
    }

    private static final int MAX_LABELS = 45;
    /** Road names may sit at any of these steps along a road. */
    private static final double ROAD_STEP = 40;
    private static final double[] ROAD_RANGE = {5000, 4500, 3500, 2500, 1500, 900};
    private static final double LINE_RANGE = 2500;
    /** Terrain this much above the sight line hides a place. The slack allows for coarse data. */
    private static final double HIDE_MARGIN = 15;
    /** Keeps names from flickering: one already on screen beats a slightly better newcomer. */
    private static final double HELD_BONUS = 12;

    private MapData data = MapData.EMPTY;
    private Terrain terrain = Terrain.UNKNOWN;
    private boolean english = true;
    private boolean showRoads = true;
    private Set<Place.Kind> kinds = EnumSet.allOf(Place.Kind.class);

    private double originLat, originLon;
    private double takeoffLat = Double.NaN, takeoffLon = Double.NaN;
    private double takeoffGround = Double.NaN;

    private Spot[] placeSpots = new Spot[0];
    private RoadLine[] roadLines = new RoadLine[0];
    private Map<String, List<Anchor>> anchorsByName = new HashMap<>();
    private final Map<String, Anchor> heldAnchors = new HashMap<>();
    private Set<String> held = new HashSet<>();

    /** A ground point in metres east and north of the origin, and above the take-off point. */
    private static class Spot {
        double east, north, up;
    }

    private static final class Anchor extends Spot {
        double dirEast, dirNorth;
        int rank;
    }

    private static final class RoadLine {
        int rank;
        Spot[] points;
    }

    private static final class Candidate {
        String key;
        Label label;
        double score;
    }

    public void setData(MapData data) {
        this.data = data;
        rebuild();
    }

    /** Call again after more terrain has loaded. */
    public void setTerrain(Terrain terrain) {
        this.terrain = terrain;
        rebuild();
    }

    /** The spot that heights are measured from. */
    public void setTakeoff(double lat, double lon) {
        if (lat == takeoffLat && lon == takeoffLon) return;
        takeoffLat = lat;
        takeoffLon = lon;
        rebuild();
    }

    public void setEnglish(boolean english) {
        if (this.english == english) return;
        this.english = english;
        rebuild();
    }

    public void setShown(boolean roads, Set<Place.Kind> kinds) {
        this.showRoads = roads;
        this.kinds = kinds.isEmpty() ? EnumSet.noneOf(Place.Kind.class) : EnumSet.copyOf(kinds);
    }

    private void rebuild() {
        heldAnchors.clear();
        anchorsByName = new HashMap<>();
        takeoffGround = Double.isNaN(takeoffLat) ? Double.NaN : terrain.heightAt(takeoffLat, takeoffLon);
        if (!data.places.isEmpty()) {
            originLat = data.places.get(0).lat;
            originLon = data.places.get(0).lon;
        } else if (!data.roads.isEmpty()) {
            originLat = data.roads.get(0).lat[0];
            originLon = data.roads.get(0).lon[0];
        }
        placeSpots = new Spot[data.places.size()];
        for (int i = 0; i < placeSpots.length; i++) {
            Place p = data.places.get(i);
            placeSpots[i] = spot(new Spot(), p.lat, p.lon);
        }
        roadLines = new RoadLine[data.roads.size()];
        for (int i = 0; i < roadLines.length; i++) {
            Road r = data.roads.get(i);
            RoadLine line = new RoadLine();
            line.rank = r.rank;
            line.points = new Spot[r.lat.length];
            for (int j = 0; j < r.lat.length; j++) line.points[j] = spot(new Spot(), r.lat[j], r.lon[j]);
            roadLines[i] = line;
            addAnchors(r.name(english), line);
        }
    }

    private Spot spot(Spot s, double lat, double lon) {
        s.east = Geo.east(originLat, originLon, lon);
        s.north = Geo.north(originLat, lat);
        double up = terrain.heightAt(lat, lon) - takeoffGround;
        s.up = Double.isNaN(up) ? 0 : up;
        return s;
    }

    private void addAnchors(String name, RoadLine line) {
        List<Anchor> list = anchorsByName.get(name);
        if (list == null) anchorsByName.put(name, list = new ArrayList<>());
        for (int j = 1; j < line.points.length; j++) {
            Spot a = line.points[j - 1], b = line.points[j];
            double de = b.east - a.east, dn = b.north - a.north;
            double length = Math.hypot(de, dn);
            if (length < 1) continue;
            int steps = Math.max(1, (int) Math.round(length / ROAD_STEP));
            for (int k = 0; k < steps; k++) {
                double t = (k + 0.5) / steps;
                Anchor m = new Anchor();
                m.east = a.east + de * t;
                m.north = a.north + dn * t;
                m.up = a.up + (b.up - a.up) * t;
                m.dirEast = de / length;
                m.dirNorth = dn / length;
                m.rank = line.rank;
                list.add(m);
            }
        }
    }

    /**
     * Names to draw for this pose, most important first.
     *
     * @param unit pixels per screen dp, so sizes suit the screen
     */
    public List<Label> labels(Pose pose, double focal, double width, double height, double unit,
                              Measure measure) {
        Projector view = new Projector(pose, focal, width, height);
        double camEast = Geo.east(originLat, originLon, pose.lon);
        double camNorth = Geo.north(originLat, pose.lat);
        List<Candidate> all = new ArrayList<>();
        addPlaces(all, view, pose, camEast, camNorth, unit, measure);
        if (showRoads) addRoads(all, view, pose, camEast, camNorth, unit, measure);
        Collections.sort(all, new Comparator<Candidate>() {
            @Override public int compare(Candidate a, Candidate b) {
                int c = Double.compare(b.score, a.score);
                return c != 0 ? c : a.key.compareTo(b.key);
            }
        });

        List<Label> chosen = new ArrayList<>();
        List<double[]> taken = new ArrayList<>();
        Set<String> nowHeld = new HashSet<>();
        double lineHeight = 22 * unit;
        for (Candidate c : all) {
            if (chosen.size() >= MAX_LABELS) break;
            List<double[]> cells = cells(c.label, lineHeight);
            if (overlaps(cells, taken, lineHeight)) continue;
            taken.addAll(cells);
            chosen.add(c.label);
            nowHeld.add(c.key);
        }
        held = nowHeld;
        return chosen;
    }

    private void addPlaces(List<Candidate> out, Projector view, Pose pose, double camEast,
                           double camNorth, double unit, Measure measure) {
        for (int i = 0; i < placeSpots.length; i++) {
            Place p = data.places.get(i);
            if (!kinds.contains(p.kind)) continue;
            Spot s = placeSpots[i];
            double e = s.east - camEast, n = s.north - camNorth;
            double distance = Math.hypot(e, n);
            if (distance > p.kind.range) continue;
            double u = s.up - pose.height - Geo.curvatureDrop(distance);
            double depth = view.depth(e, n, u);
            if (depth < Projector.NEAR) continue;
            double x = view.x(e, n, u, depth), y = view.y(e, n, u, depth);
            double stem = 34 * unit;
            if (x < 0 || x > view.width || y < stem || y > view.height) continue;
            if (hidden(pose, e, n, u, distance)) continue;
            String text = p.name(english);
            // 24 leaves room for the coloured dot beside the name.
            double w = measure.width(text, false) + 24 * unit;
            double half = w / 2 + 4 * unit;
            double textX = half * 2 > view.width ? view.width / 2
                    : Math.max(half, Math.min(view.width - half, x));
            Candidate c = new Candidate();
            c.key = "p" + p.id;
            c.label = new Label(text, p.kind, -1, x, y, textX, y - stem, 0, distance, w);
            c.score = p.kind.importance + 20 * (1 - distance / p.kind.range)
                    + (held.contains(c.key) ? HELD_BONUS : 0);
            out.add(c);
        }
    }

    private void addRoads(List<Candidate> out, Projector view, Pose pose, double camEast,
                          double camNorth, double unit, Measure measure) {
        double margin = 30 * unit;
        for (Map.Entry<String, List<Anchor>> entry : anchorsByName.entrySet()) {
            Anchor before = heldAnchors.get(entry.getKey());
            Anchor best = null;
            double bestCost = Double.MAX_VALUE, bestX = 0, bestY = 0, bestDistance = 0, bestAngle = 0;
            double textWidth = measure.width(entry.getKey(), true) + 8 * unit;
            for (Anchor a : entry.getValue()) {
                double e = a.east - camEast, n = a.north - camNorth;
                double distance = Math.hypot(e, n);
                if (distance > ROAD_RANGE[a.rank]) continue;
                double u = a.up - pose.height - Geo.curvatureDrop(distance);
                double depth = view.depth(e, n, u);
                if (depth < Projector.NEAR) continue;
                double x = view.x(e, n, u, depth), y = view.y(e, n, u, depth);
                if (x < margin || x > view.width - margin || y < margin || y > view.height - margin) continue;
                // Prefer the near part of the road, and the middle of the picture.
                double off = Math.hypot(x / view.width - 0.5, y / view.height - 0.5);
                double cost = depth * (1 + 2 * off);
                if (a == before) cost *= 0.5;
                if (cost >= bestCost) continue;
                // The whole name must fit in the picture, not just its middle.
                double angle = roadAngle(view, pose, a, camEast, camNorth, distance);
                double halfX = Math.abs(Math.cos(Math.toRadians(angle))) * textWidth / 2;
                double halfY = Math.abs(Math.sin(Math.toRadians(angle))) * textWidth / 2;
                if (x < halfX || x > view.width - halfX || y < halfY || y > view.height - halfY) continue;
                if (!hidden(pose, e, n, u, distance)) {
                    best = a;
                    bestAngle = angle;
                    bestCost = cost;
                    bestX = x;
                    bestY = y;
                    bestDistance = distance;
                }
            }
            if (best == null) {
                heldAnchors.remove(entry.getKey());
                continue;
            }
            heldAnchors.put(entry.getKey(), best);
            Candidate c = new Candidate();
            c.key = "r" + entry.getKey();
            c.label = new Label(entry.getKey(), null, best.rank, bestX, bestY, bestX, bestY, bestAngle,
                    bestDistance, textWidth);
            c.score = 64 - best.rank * 5 + 20 * (1 - bestDistance / ROAD_RANGE[best.rank])
                    + (held.contains(c.key) ? HELD_BONUS : 0);
            out.add(c);
        }
    }

    /** The road's slope on the picture, turned so that the text is never upside down. */
    private static double roadAngle(Projector view, Pose pose, Anchor a, double camEast,
                                    double camNorth, double distance) {
        double e = a.east - camEast, n = a.north - camNorth;
        double u = a.up - pose.height - Geo.curvatureDrop(distance);
        double step = Math.max(1, view.depth(e, n, u) * 0.02);
        double e1 = e - a.dirEast * step, n1 = n - a.dirNorth * step;
        double e2 = e + a.dirEast * step, n2 = n + a.dirNorth * step;
        double d1 = view.depth(e1, n1, u), d2 = view.depth(e2, n2, u);
        if (d1 <= 0 || d2 <= 0) return 0;
        double angle = Math.toDegrees(Math.atan2(
                view.y(e2, n2, u, d2) - view.y(e1, n1, u, d1),
                view.x(e2, n2, u, d2) - view.x(e1, n1, u, d1)));
        if (angle > 90) angle -= 180;
        if (angle < -90) angle += 180;
        return angle;
    }

    /** True when a hill stands between the camera and the spot. */
    private boolean hidden(Pose pose, double e, double n, double u, double distance) {
        if (distance < 200 || Double.isNaN(takeoffGround)) return false;
        int steps = (int) Math.min(24, distance / 80);
        for (int i = 1; i < steps; i++) {
            double t = i / (double) steps;
            double ground = terrain.heightAt(Geo.latAt(pose.lat, n * t), Geo.lonAt(pose.lat, pose.lon, e * t))
                    - takeoffGround - pose.height - Geo.curvatureDrop(distance * t);
            if (ground > u * t + HIDE_MARGIN) return true;
        }
        return false;
    }

    /** Covers the text with squares along its length, so slanted road names take only their own room. */
    private static List<double[]> cells(Label l, double size) {
        List<double[]> out = new ArrayList<>();
        double a = Math.toRadians(l.angle);
        int count = Math.max(1, (int) Math.ceil(l.textWidth / size));
        double gap = count == 1 ? 0 : (l.textWidth - size) / (count - 1);
        for (int i = 0; i < count; i++) {
            double along = (i - (count - 1) / 2.0) * gap;
            out.add(new double[]{l.textX + Math.cos(a) * along, l.textY + Math.sin(a) * along});
        }
        return out;
    }

    private static boolean overlaps(List<double[]> cells, List<double[]> taken, double size) {
        for (double[] a : cells) {
            for (double[] b : taken) {
                if (Math.abs(a[0] - b[0]) < size && Math.abs(a[1] - b[1]) < size) return true;
            }
        }
        return false;
    }

    /** Sends every road near the drone to the sink, cut off where it passes behind the camera. */
    public void roadLines(Pose pose, double focal, double width, double height, LineSink sink) {
        Projector view = new Projector(pose, focal, width, height);
        double camEast = Geo.east(originLat, originLon, pose.lon);
        double camNorth = Geo.north(originLat, pose.lat);
        for (RoadLine line : roadLines) {
            for (int j = 1; j < line.points.length; j++) {
                Spot a = line.points[j - 1], b = line.points[j];
                double ae = a.east - camEast, an = a.north - camNorth;
                double be = b.east - camEast, bn = b.north - camNorth;
                double da = Math.hypot(ae, an), db = Math.hypot(be, bn);
                if (Math.min(da, db) > LINE_RANGE) continue;
                double au = a.up - pose.height - Geo.curvatureDrop(da);
                double bu = b.up - pose.height - Geo.curvatureDrop(db);
                double za = view.depth(ae, an, au), zb = view.depth(be, bn, bu);
                if (za < Projector.NEAR && zb < Projector.NEAR) continue;
                if (za < Projector.NEAR) {
                    double t = (Projector.NEAR - za) / (zb - za);
                    ae += (be - ae) * t; an += (bn - an) * t; au += (bu - au) * t; za = Projector.NEAR;
                } else if (zb < Projector.NEAR) {
                    double t = (Projector.NEAR - zb) / (za - zb);
                    be += (ae - be) * t; bn += (an - bn) * t; bu += (au - bu) * t; zb = Projector.NEAR;
                }
                double x1 = view.x(ae, an, au, za), y1 = view.y(ae, an, au, za);
                double x2 = view.x(be, bn, bu, zb), y2 = view.y(be, bn, bu, zb);
                if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > width
                        || Math.max(y1, y2) < 0 || Math.min(y1, y2) > height) continue;
                sink.line((float) x1, (float) y1, (float) x2, (float) y2, line.rank);
            }
        }
    }
}
