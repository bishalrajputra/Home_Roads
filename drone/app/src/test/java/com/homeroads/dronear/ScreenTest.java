package com.homeroads.dronear;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Looper;
import android.view.View;

import com.homeroads.dronear.core.Overpass;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.util.concurrent.TimeUnit;

/** Opens the real screens on the computer. With -Dshots=folder it also saves pictures of them. */
@RunWith(RobolectricTestRunner.class)
public class ScreenTest {
    private static Bitmap shoot(MainActivity a, String name) throws Exception {
        View v = a.getWindow().getDecorView();
        Bitmap b = Bitmap.createBitmap(v.getWidth(), v.getHeight(), Bitmap.Config.ARGB_8888);
        v.draw(new Canvas(b));
        String dir = System.getProperty("shots");
        if (dir != null) {
            try (FileOutputStream out = new FileOutputStream(new File(dir, name + ".png"))) {
                b.compress(Bitmap.CompressFormat.PNG, 100, out);
            }
        }
        return b;
    }

    @Test public void menuAndDemoShow() throws Exception {
        MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get();
        shoot(a, "menu");
        a.overlay.labeler.setData(Overpass.parse(new InputStreamReader(
                getClass().getResourceAsStream("/sample-map.json"), "UTF-8")));
        a.startDemo(28.2100, 83.9850);
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(2, TimeUnit.SECONDS);
        assertTrue(a.overlay.getWidth() > 0);
        assertEquals(16 / 9.0, a.overlay.getWidth() / (double) a.overlay.getHeight(), 0.01);
        Bitmap b = shoot(a, "demo");
        // Sky at the top of the video and ground at the bottom.
        int x = b.getWidth() / 2;
        assertNotEquals(b.getPixel(x, 4), b.getPixel(x, b.getHeight() - 4));
        a.onBackPressed();
        shoot(a, "menu-again");
    }
}
