package com.homeroads.dronear.core;

/**
 * The camera's view width. "focal" is the focal length divided by the picture width, which is the
 * 35 mm equivalent focal length divided by 36.
 */
public final class Lens {
    /** Mavic 2 Pro, whole sensor (photos and "Full FOV" video): 28 mm equivalent. */
    public static final double MAVIC_2_PRO_WIDE = 28.0 / 36.0;
    /** Mavic 2 Pro, "HQ" 4K video, which uses only the middle of the sensor: about 40 mm. */
    public static final double MAVIC_2_PRO_HQ = 40.0 / 36.0;

    private Lens() {}
}
