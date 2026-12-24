package com.homeroads.dronear.core;

/** One name to draw on the picture. Positions are in pixels of the picture. */
public final class Label {
    public final String text;
    /** Null for a road name. */
    public final Place.Kind kind;
    public final int roadRank;
    /** The spot on the ground (places) or the middle of the text (roads). */
    public final float x;
    public final float y;
    /** Text middle; for places it floats above the ground spot. */
    public final float textX;
    public final float textY;
    /** Degrees clockwise. Always 0 for places. */
    public final float angle;
    public final float distance;
    public final float textWidth;

    Label(String text, Place.Kind kind, int roadRank, double x, double y, double textX, double textY,
          double angle, double distance, double textWidth) {
        this.text = text;
        this.kind = kind;
        this.roadRank = roadRank;
        this.x = (float) x;
        this.y = (float) y;
        this.textX = (float) textX;
        this.textY = (float) textY;
        this.angle = (float) angle;
        this.distance = (float) distance;
        this.textWidth = (float) textWidth;
    }

    public boolean isRoad() {
        return kind == null;
    }
}
