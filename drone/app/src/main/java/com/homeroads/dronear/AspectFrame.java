package com.homeroads.dronear;

import android.content.Context;
import android.widget.FrameLayout;

/** Keeps the video's shape, with black bars where the screen is a different shape. */
public class AspectFrame extends FrameLayout {
    private double aspect = 16.0 / 9.0;

    public AspectFrame(Context context) {
        super(context);
    }

    void setAspect(double widthOverHeight) {
        if (Math.abs(widthOverHeight - aspect) < 0.005) return;
        aspect = widthOverHeight;
        requestLayout();
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int w = MeasureSpec.getSize(widthSpec), h = MeasureSpec.getSize(heightSpec);
        if (w > h * aspect) w = (int) Math.round(h * aspect);
        else h = (int) Math.round(w / aspect);
        super.onMeasure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY));
    }
}
