package com.homeroads.dronear.core;

import java.util.Collections;
import java.util.List;

public final class MapData {
    public static final MapData EMPTY =
            new MapData(Collections.<Place>emptyList(), Collections.<Road>emptyList());

    public final List<Place> places;
    public final List<Road> roads;

    public MapData(List<Place> places, List<Road> roads) {
        this.places = Collections.unmodifiableList(places);
        this.roads = Collections.unmodifiableList(roads);
    }
}
