package com.homeroads.dronear.core;

/** One named point on the map. */
public final class Place {
    public enum Kind {
        // The first number is importance (higher wins a crowded spot), the second is how far away,
        // in metres, the name is still worth showing.
        CITY(100, 40000), TOWN(90, 20000), VILLAGE(80, 9000), PEAK(76, 12000),
        HOSPITAL(74, 3000), SUBURB(70, 5000), STATION(66, 3000), HAMLET(62, 4000),
        SCHOOL(56, 1800), WORSHIP(54, 1800), SIGHT(52, 2000), WATER(50, 3000), PARK(48, 2000),
        FUEL(42, 1200), BANK(36, 700), FOOD(32, 600), SHOP(28, 500), OTHER(24, 600);

        public final int importance;
        public final double range;

        Kind(int importance, double range) {
            this.importance = importance;
            this.range = range;
        }
    }

    public final long id;
    public final Kind kind;
    public final String localName;
    /** Null when the map has no English name. */
    public final String englishName;
    public final double lat;
    public final double lon;

    public Place(long id, Kind kind, String localName, String englishName, double lat, double lon) {
        this.id = id;
        this.kind = kind;
        this.localName = localName;
        this.englishName = englishName;
        this.lat = lat;
        this.lon = lon;
    }

    public String name(boolean english) {
        return english && englishName != null ? englishName : localName;
    }
}
