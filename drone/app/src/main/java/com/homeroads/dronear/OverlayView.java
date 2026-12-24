package com.homeroads.dronear;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.view.MotionEvent;
import android.view.View;

import com.homeroads.dronear.core.Label;
import com.homeroads.dronear.core.Labeler;
import com.homeroads.dronear.core.Place;
import com.homeroads.dronear.core.Pose;
import com.homeroads.dronear.core.Projector;

import java.util.List;

/** Draws the names over the video. In the demo it also draws a simple ground and sky. */
public class OverlayView extends View implements Labeler.Measure, Labeler.LineSink {
    interface PoseSource {
        /** The pose to draw now, or null when there is none yet. */
        Pose pose();
    }

    interface DragListener {
        void onDrag(float dxFraction, float dyFraction);
    }

    final Labeler labeler = new Labeler();
    private final float dp = getResources().getDisplayMetrics().density;
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint roadText = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF box = new RectF();

    PoseSource source;
    double focal;
    double yawTrim, pitchTrim;
    boolean lines;
    boolean demo;
    /** When set, dragging moves the names to match the video. */
    DragListener drag;
    private float lastX, lastY;
    private Canvas canvas;

    public OverlayView(Context context) {
        super(context);
        text.setTextSize(13 * dp);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        text.setColor(Color.WHITE);
        roadText.setTextSize(14 * dp);
        roadText.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        roadText.setTextAlign(Paint.Align.CENTER);
        roadText.setStrokeJoin(Paint.Join.ROUND);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
    }

    @Override public double width(String s, boolean road) {
        return (road ? roadText : text).measureText(s);
    }

    @Override protected void onDraw(Canvas c) {
        super.onDraw(c);
        drawScene(c);
        postInvalidateOnAnimation();
    }

    /** Also called by the recorder, with its own canvas. */
    void drawScene(Canvas c) {
        Pose raw = source == null ? null : source.pose();
        int w = getWidth(), h = getHeight();
        if (raw != null && w > 0 && h > 0) {
            Pose pose = raw.turned(yawTrim, pitchTrim);
            canvas = c;
            if (demo) drawDemoGround(c, pose, w, h);
            if (demo || lines) labeler.roadLines(pose, focal, w, h, this);
            List<Label> labels = labeler.labels(pose, focal, w, h, dp, this);
            for (int i = labels.size() - 1; i >= 0; i--) {
                Label l = labels.get(i);
                if (l.isRoad()) drawRoad(c, l); else drawPlace(c, l);
            }
            canvas = null;
        }
    }

    @Override public void line(float x1, float y1, float x2, float y2, int rank) {
        line.setColor(demo ? 0xFFE9E4D4 : 0xB3FFD75E);
        line.setStrokeWidth((rank <= 2 ? 4f : rank <= 4 ? 2.6f : 1.4f) * dp * (demo ? 1.3f : 0.8f));
        canvas.drawLine(x1, y1, x2, y2, line);
    }

    private void drawPlace(Canvas c, Label l) {
        int colour = colour(l.kind);
        line.setColor(0xCCFFFFFF);
        line.setStrokeWidth(1.4f * dp);
        c.drawLine(l.x, l.y, l.x, l.textY + 10 * dp, line);
        fill.setColor(colour);
        c.drawCircle(l.x, l.y, 3 * dp, fill);
        float left = l.textX - l.textWidth / 2;
        box.set(left, l.textY - 10.5f * dp, left + l.textWidth, l.textY + 10.5f * dp);
        fill.setColor(0xD6101820);
        c.drawRoundRect(box, 10.5f * dp, 10.5f * dp, fill);
        fill.setColor(colour);
        c.drawCircle(left + 10 * dp, l.textY, 4 * dp, fill);
        c.drawText(l.text, left + 17 * dp, l.textY + 4.6f * dp, text);
    }

    private void drawRoad(Canvas c, Label l) {
        c.save();
        c.rotate(l.angle, l.textX, l.textY);
        float base = l.textY + 5 * dp;
        roadText.setStyle(Paint.Style.STROKE);
        roadText.setStrokeWidth(4 * dp);
        roadText.setColor(0xE6101820);
        c.drawText(l.text, l.textX, base, roadText);
        roadText.setStyle(Paint.Style.FILL);
        roadText.setColor(l.roadRank <= 2 ? 0xFFFFD75E : Color.WHITE);
        c.drawText(l.text, l.textX, base, roadText);
        c.restore();
    }

    private void drawDemoGround(Canvas c, Pose pose, int w, int h) {
        // The horizon: a far point straight ahead at eye level.
        double yaw = Math.toRadians(pose.yaw);
        double e = Math.sin(yaw) * 1000, n = Math.cos(yaw) * 1000;
        Projector view = new Projector(pose, focal, w, h);
        double depth = view.depth(e, n, 0);
        float horizon = depth <= 1 ? 0 : (float) Math.max(0, Math.min(h, view.y(e, n, 0, depth)));
        fill.setColor(Color.WHITE);
        if (horizon > 0) {
            fill.setShader(new LinearGradient(0, horizon - h * 0.6f, 0, horizon, 0xFF5B8FC4, 0xFFD5E3EC, Shader.TileMode.CLAMP));
            c.drawRect(0, 0, w, horizon, fill);
        }
        fill.setShader(new LinearGradient(0, horizon, 0, horizon + h * 0.7f, 0xFF9DAE98, 0xFF5E7359, Shader.TileMode.CLAMP));
        c.drawRect(0, horizon, w, h, fill);
        fill.setShader(null);
    }

    private static int colour(Place.Kind kind) {
        switch (kind) {
            case HOSPITAL: return 0xFFFF5B5B;
            case SCHOOL: return 0xFFFFB347;
            case WORSHIP: return 0xFFFF8AD0;
            case PARK: return 0xFF6BD66B;
            case WATER: return 0xFF5EC4FF;
            case STATION: return 0xFFB79BFF;
            case PEAK: return 0xFFD0B090;
            case FOOD:
            case SHOP: return 0xFF62E0D0;
            case BANK:
            case FUEL: return 0xFF9CE05A;
            case SIGHT: return 0xFFFFE066;
            case OTHER: return 0xFFC5CCD3;
            default: return 0xFFFFFFFF; // Towns, villages and other areas.
        }
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        if (drag == null) return false;
        if (e.getActionMasked() == MotionEvent.ACTION_MOVE && getWidth() > 0) {
            drag.onDrag((e.getX() - lastX) / getWidth(), (e.getY() - lastY) / getWidth());
        }
        lastX = e.getX();
        lastY = e.getY();
        return true;
    }
}
