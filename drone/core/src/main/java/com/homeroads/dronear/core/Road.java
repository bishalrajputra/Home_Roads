package com.homeroads.dronear.core;

/** One stretch of a named road. A long road is many of these with the same name. */
public final class Road {
    public final long id;
    /** 0 is a motorway, 5 is a small street or path. */
    public final int rank;
    public final String localName;
    public final String englishName;
    public final double[] lat;
    public final double[] lon;

    public Road(long id, int rank, String localName, String englishName, double[] lat, double[] lon) {
        this.id = id;
        this.rank = rank;
        this.localName = localName;
        this.englishName = englishName;
        this.lat = lat;
        this.lon = lon;
    }

    public String name(boolean english) {
        return english && englishName != null ? englishName : localName;
    }
}
