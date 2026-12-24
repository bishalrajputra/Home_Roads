package com.homeroads.dronear.core;

/** Ground height above sea level in metres, or NaN where it is not known. */
public interface Terrain {
    double heightAt(double lat, double lon);

    Terrain UNKNOWN = new Terrain() {
        @Override public double heightAt(double lat, double lon) {
            return Double.NaN;
        }
    };
}
