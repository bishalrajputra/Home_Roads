package com.homeroads.dronear.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.junit.Test;

import java.io.IOException;
import java.io.StringReader;
import java.util.Locale;

public class OverpassTest {
    @Test public void readsRoadsAndPlaces() throws IOException {
        MapData d = Overpass.parse(new StringReader("{\"version\":0.6,\"osm3s\":{\"a\":\"b\"},\"elements\":["
                + "{\"type\":\"way\",\"id\":5,\"bounds\":{\"minlat\":1},\"nodes\":[1,2],"
                + "\"geometry\":[{\"lat\":1.0,\"lon\":2.0},null,{\"lat\":1.1,\"lon\":2.1}],"
                + "\"tags\":{\"highway\":\"primary_link\",\"name\":\"मुख्य सडक\",\"name:en\":\"Main Road\"}},"
                + "{\"type\":\"node\",\"id\":5,\"lat\":3.0,\"lon\":4.0,\"tags\":{\"amenity\":\"hospital\",\"name\":\"City Hospital\"}},"
                + "{\"type\":\"way\",\"id\":6,\"center\":{\"lat\":5.0,\"lon\":6.0},\"nodes\":[1],\"tags\":{\"leisure\":\"park\",\"name\":\"Park\"}},"
                + "{\"type\":\"way\",\"id\":6,\"center\":{\"lat\":5.0,\"lon\":6.0},\"tags\":{\"leisure\":\"park\",\"name\":\"Park\"}},"
                + "{\"type\":\"node\",\"id\":7,\"lat\":3.0,\"lon\":4.0,\"tags\":{\"shop\":\"yes\"}}]}"));
        assertEquals(1, d.roads.size());
        Road r = d.roads.get(0);
        assertEquals("Main Road", r.name(true));
        assertEquals("मुख्य सडक", r.name(false));
        assertEquals(2, r.rank);
        assertEquals(2, r.lat.length);
        assertEquals(2, d.places.size());
        assertEquals(Place.Kind.HOSPITAL, d.places.get(0).kind);
        assertNull(d.places.get(0).englishName);
        assertEquals("City Hospital", d.places.get(0).name(true));
        assertEquals(5.0, d.places.get(1).lat, 0);
    }

    @Test public void aServerTimeoutIsAnErrorNotAnEmptyMap() {
        try {
            Overpass.parse(new StringReader("{\"elements\":[],\"remark\":\"runtime error: Query timed out\"}"));
            fail();
        } catch (IOException expected) {
            assertTrue(expected.getMessage().contains("timed out"));
        }
    }

    @Test public void queryIsTheSameInEveryPhoneLanguage() {
        Locale old = Locale.getDefault();
        try {
            Locale.setDefault(new Locale("ar", "EG"));
            assertTrue(Overpass.query(28.21, 83.985, 1800).contains("(around:1800,28.2100,83.9850)"));
        } finally {
            Locale.setDefault(old);
        }
    }

    @Test public void nearbySpotsShareOneRequest() {
        assertEquals(Overpass.query(Overpass.snap(28.2101), Overpass.snap(83.9849), 1800),
                Overpass.query(Overpass.snap(28.2089), Overpass.snap(83.9861), 1800));
    }

    @Test public void aSavedAreaIsUsedUntilTheDroneNearsItsEdge() {
        double north = Geo.latAt(28.2, 3900), tooFar = Geo.latAt(28.2, 4100);
        assertTrue(Overpass.covers(28.2, 83.98, Overpass.SAVED_RADIUS, north, 83.98));
        assertFalse(Overpass.covers(28.2, 83.98, Overpass.SAVED_RADIUS, tooFar, 83.98));
        // Rounding to the grid must never leave the drone outside its own map.
        assertTrue(Overpass.covers(Overpass.snap(28.2024), Overpass.snap(83.9824),
                Overpass.NEAR_RADIUS, 28.2024, 83.9824));
    }
}
