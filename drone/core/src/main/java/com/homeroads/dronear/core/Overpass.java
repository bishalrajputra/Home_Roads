package com.homeroads.dronear.core;

import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;

import java.io.IOException;
import java.io.Reader;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Asks OpenStreetMap's Overpass service for names around a spot, and reads its answer. */
public final class Overpass {
    /** Streets, shops and other small things. */
    public static final int NEAR_RADIUS = 1800;
    /** The same, for an area the person saves to use without internet. */
    public static final int SAVED_RADIUS = 5000;
    /** Main roads reach this much further than the small things. */
    private static final int ROAD_EXTRA = 3200;
    /** Towns, villages and peaks. */
    public static final int FAR_RADIUS = 15000;

    private static final double GRID = 0.005;

    private Overpass() {}

    /** Rounds to a grid of about 500 m so nearby requests share one saved answer. */
    public static double snap(double degrees) {
        return Math.round(degrees / GRID) * GRID;
    }

    /** True while a map with this middle and radius still shows enough around the drone. */
    public static boolean covers(double midLat, double midLon, int radius, double lat, double lon) {
        return Geo.distance(midLat, midLon, lat, lon) <= radius - 1000;
    }

    public static String query(double lat, double lon, int nearRadius) {
        String near = around(nearRadius, lat, lon);
        String road = around(nearRadius + ROAD_EXTRA, lat, lon);
        String far = around(FAR_RADIUS, lat, lon);
        return "[out:json][timeout:60];("
                + "way" + near + "[highway][name];"
                + "way" + road + "[highway~\"^(motorway|trunk|primary|secondary)$\"][name];"
                + ");out geom;("
                + "node" + far + "[place~\"^(city|town|village|suburb|quarter|neighbourhood|hamlet)$\"][name];"
                + "node" + far + "[natural=peak][name];"
                + "nwr" + near + "[amenity][name];"
                + "nwr" + near + "[shop][name];"
                + "nwr" + near + "[tourism][name];"
                + "nwr" + near + "[historic][name];"
                + "nwr" + near + "[leisure][name];"
                + "nwr" + near + "[office][name];"
                + "nwr" + near + "[railway=station][name];"
                + "nwr" + near + "[aeroway][name];"
                + "nwr" + near + "[natural=water][name];"
                + "way" + near + "[building][name];"
                + ");out center;";
    }

    private static String around(int radius, double lat, double lon) {
        return String.format(Locale.ROOT, "(around:%d,%.4f,%.4f)", radius, lat, lon);
    }

    public static MapData parse(Reader json) throws IOException {
        List<Place> places = new ArrayList<>();
        List<Road> roads = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        boolean hasElements = false;
        JsonReader in = new JsonReader(json);
        in.beginObject();
        while (in.hasNext()) {
            String key = in.nextName();
            if (key.equals("elements")) {
                hasElements = true;
                in.beginArray();
                while (in.hasNext()) readElement(in, places, roads, seen);
                in.endArray();
            } else if (key.equals("remark")) {
                // Overpass reports running out of time or memory here, with a normal 200 answer.
                String remark = in.nextString();
                if (remark.contains("error")) throw new IOException("Overpass: " + remark);
            } else {
                in.skipValue();
            }
        }
        in.endObject();
        if (!hasElements) throw new IOException("Overpass sent no map data");
        return new MapData(places, roads);
    }

    private static void readElement(JsonReader in, List<Place> places, List<Road> roads,
                                    Set<String> seen) throws IOException {
        String type = "";
        long id = 0;
        double lat = Double.NaN, lon = Double.NaN;
        List<double[]> line = null;
        Map<String, String> tags = new HashMap<>();
        in.beginObject();
        while (in.hasNext()) {
            switch (in.nextName()) {
                case "type": type = in.nextString(); break;
                case "id": id = in.nextLong(); break;
                case "lat": lat = in.nextDouble(); break;
                case "lon": lon = in.nextDouble(); break;
                case "center": {
                    double[] c = readPoint(in);
                    lat = c[0];
                    lon = c[1];
                    break;
                }
                case "geometry":
                    line = new ArrayList<>();
                    in.beginArray();
                    while (in.hasNext()) {
                        if (in.peek() == JsonToken.NULL) in.nextNull();
                        else line.add(readPoint(in));
                    }
                    in.endArray();
                    break;
                case "tags":
                    in.beginObject();
                    while (in.hasNext()) tags.put(in.nextName(), in.nextString());
                    in.endObject();
                    break;
                default: in.skipValue();
            }
        }
        in.endObject();

        String name = tags.get("name");
        if (name == null || name.trim().isEmpty() || !seen.add(type + id)) return;
        String english = tags.get("name:en");
        if (english == null) english = tags.get("int_name");

        if (line != null && tags.containsKey("highway")) {
            if (line.size() < 2) return;
            double[] lats = new double[line.size()];
            double[] lons = new double[line.size()];
            for (int i = 0; i < lats.length; i++) {
                lats[i] = line.get(i)[0];
                lons[i] = line.get(i)[1];
            }
            roads.add(new Road(id, roadRank(tags.get("highway")), name, english, lats, lons));
        } else if (!Double.isNaN(lat) && !Double.isNaN(lon)) {
            // A node, a way and a relation can share a number, so keep their ids apart.
            long key = id * 4 + (type.equals("node") ? 0 : type.equals("way") ? 1 : 2);
            places.add(new Place(key, kindOf(tags), name, english, lat, lon));
        }
    }

    private static double[] readPoint(JsonReader in) throws IOException {
        double[] p = {Double.NaN, Double.NaN};
        in.beginObject();
        while (in.hasNext()) {
            String k = in.nextName();
            if (k.equals("lat")) p[0] = in.nextDouble();
            else if (k.equals("lon")) p[1] = in.nextDouble();
            else in.skipValue();
        }
        in.endObject();
        return p;
    }

    static int roadRank(String highway) {
        if (highway.startsWith("motorway")) return 0;
        if (highway.startsWith("trunk")) return 1;
        if (highway.startsWith("primary")) return 2;
        if (highway.startsWith("secondary")) return 3;
        if (highway.startsWith("tertiary")) return 4;
        return 5;
    }

    static Place.Kind kindOf(Map<String, String> tags) {
        String place = or(tags.get("place"));
        switch (place) {
            case "city": return Place.Kind.CITY;
            case "town": return Place.Kind.TOWN;
            case "village": return Place.Kind.VILLAGE;
            case "suburb":
            case "quarter": return Place.Kind.SUBURB;
            case "neighbourhood":
            case "hamlet": return Place.Kind.HAMLET;
            default:
        }
        if ("peak".equals(tags.get("natural"))) return Place.Kind.PEAK;
        if ("water".equals(tags.get("natural"))) return Place.Kind.WATER;
        if ("station".equals(tags.get("railway")) || tags.containsKey("aeroway")) return Place.Kind.STATION;
        switch (or(tags.get("amenity"))) {
            case "hospital":
            case "clinic": return Place.Kind.HOSPITAL;
            case "school":
            case "college":
            case "university": return Place.Kind.SCHOOL;
            case "place_of_worship": return Place.Kind.WORSHIP;
            case "bus_station": return Place.Kind.STATION;
            case "fuel": return Place.Kind.FUEL;
            case "bank":
            case "atm": return Place.Kind.BANK;
            case "restaurant":
            case "cafe":
            case "fast_food":
            case "bar":
            case "pub": return Place.Kind.FOOD;
            default:
        }
        if (tags.containsKey("tourism") || tags.containsKey("historic")) return Place.Kind.SIGHT;
        if (tags.containsKey("leisure")) return Place.Kind.PARK;
        if (tags.containsKey("shop")) return Place.Kind.SHOP;
        return Place.Kind.OTHER;
    }

    private static String or(String s) {
        return s == null ? "" : s;
    }
}
