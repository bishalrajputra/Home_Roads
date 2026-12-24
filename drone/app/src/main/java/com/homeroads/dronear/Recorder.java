package com.homeroads.dronear;

import android.content.ContentValues;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.media.MediaRecorder;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Log;
import android.view.Choreographer;
import android.view.Surface;
import android.view.TextureView;

import java.io.File;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Records the drone's picture with the names on it, without the buttons. The result goes to the
 * phone's gallery, in Movies/HomeRoadsDrone. There is no sound. Main thread only.
 */
final class Recorder implements Choreographer.FrameCallback {
    private static final String TAG = "HomeRoadsDrone";
    private static final String FOLDER = "HomeRoadsDrone";
    private static final int LONG_SIDE = 1920, MAX_HEIGHT = 1080;
    private static final long FRAME_NS = 1_000_000_000L / 30;

    interface Failed {
        void onFailed();
    }

    private final Context context;
    private final OverlayView overlay;
    /** Null in the demo. */
    private final TextureView video;
    private final Failed failed;
    private final Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final RectF target = new RectF();

    private MediaRecorder recorder;
    private Surface surface;
    private ParcelFileDescriptor file;
    private Uri entry;
    private File oldStyleFile;
    private Bitmap frame;
    private int width, height;
    private long nextFrame;
    private long started;
    private int frames;

    Recorder(Context context, OverlayView overlay, TextureView video, Failed failed) {
        this.context = context;
        this.overlay = overlay;
        this.video = video;
        this.failed = failed;
    }

    void start() throws IOException {
        double aspect = overlay.getWidth() / (double) overlay.getHeight();
        int[] sizes = {LONG_SIDE, 1280};
        IOException last = null;
        for (int size : sizes) {
            size(size, aspect);
            try {
                open();
                started = SystemClock.elapsedRealtime();
                Choreographer.getInstance().postFrameCallback(this);
                return;
            } catch (IOException | RuntimeException e) {
                // Some phones cannot record the bigger size, so try the smaller one.
                Log.w(TAG, "Cannot record at " + width + "x" + height, e);
                release();
                discard();
                last = e instanceof IOException ? (IOException) e : new IOException(e);
            }
        }
        throw last;
    }

    private void size(int longSide, double aspect) {
        double h = Math.min(longSide / aspect, MAX_HEIGHT * longSide / (double) LONG_SIDE);
        // Video encoders want sizes in steps of 16 or at least 2; 8 suits them and hides the rounding.
        height = (int) Math.round(h / 8) * 8;
        width = (int) Math.round(h * aspect / 8) * 8;
    }

    private void open() throws IOException {
        String name = "Drone_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date()) + ".mp4";
        MediaRecorder r = new MediaRecorder();
        recorder = r;
        r.setVideoSource(MediaRecorder.VideoSource.SURFACE);
        r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        r.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
        r.setVideoSize(width, height);
        r.setVideoFrameRate(30);
        r.setVideoEncodingBitRate(width >= 1600 ? 16_000_000 : 8_000_000);
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Video.Media.DISPLAY_NAME, name);
            v.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
            v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/" + FOLDER);
            v.put(MediaStore.Video.Media.IS_PENDING, 1);
            entry = context.getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
            if (entry == null) throw new IOException("No storage for the video");
            file = context.getContentResolver().openFileDescriptor(entry, "rw");
            if (file == null) throw new IOException("No storage for the video");
            r.setOutputFile(file.getFileDescriptor());
        } else {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), FOLDER);
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No storage for the video");
            oldStyleFile = new File(dir, name);
            r.setOutputFile(oldStyleFile.getPath());
        }
        r.setOnErrorListener(new MediaRecorder.OnErrorListener() {
            @Override public void onError(MediaRecorder mr, int what, int extra) {
                Log.w(TAG, "Recorder error " + what + " " + extra);
                failed.onFailed();
            }
        });
        r.prepare();
        surface = r.getSurface();
        r.start();
    }

    long seconds() {
        return (SystemClock.elapsedRealtime() - started) / 1000;
    }

    @Override public void doFrame(long now) {
        if (recorder == null) return;
        Choreographer.getInstance().postFrameCallback(this);
        if (now < nextFrame) return;
        nextFrame = Math.max(nextFrame + FRAME_NS, now - FRAME_NS);
        try {
            Canvas c = surface.lockHardwareCanvas();
            try {
                paint(c);
            } finally {
                surface.unlockCanvasAndPost(c);
            }
            frames++;
        } catch (RuntimeException e) {
            Log.w(TAG, "Recording stopped", e);
            failed.onFailed();
        }
    }

    void paint(Canvas c) {
        c.drawColor(Color.BLACK);
        int vw = overlay.getWidth(), vh = overlay.getHeight();
        if (vw == 0 || vh == 0) return;
        float scale = Math.min(width / (float) vw, height / (float) vh);
        c.translate((width - vw * scale) / 2, (height - vh * scale) / 2);
        c.scale(scale, scale);
        c.clipRect(0, 0, vw, vh);
        if (video != null && video.isAvailable()) {
            // The live picture is about 720 lines; the names are drawn on top at full sharpness.
            if (frame == null) frame = Bitmap.createBitmap(1280, Math.max(2, 1280 * vh / vw), Bitmap.Config.ARGB_8888);
            video.getBitmap(frame);
            target.set(0, 0, vw, vh);
            c.drawBitmap(frame, null, target, smooth);
        }
        overlay.drawScene(c);
    }

    /** Returns true when a video was saved. */
    boolean stop() {
        if (recorder == null) return false;
        Choreographer.getInstance().removeFrameCallback(this);
        boolean good = frames > 0;
        try {
            recorder.stop();
        } catch (RuntimeException e) {
            // Thrown when nothing usable was recorded, such as when stopped at once.
            Log.w(TAG, "Nothing recorded", e);
            good = false;
        }
        release();
        if (!good) {
            discard();
        } else if (entry != null) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Video.Media.IS_PENDING, 0);
            context.getContentResolver().update(entry, v, null, null);
        } else if (oldStyleFile != null) {
            MediaScannerConnection.scanFile(context, new String[]{oldStyleFile.getPath()}, null, null);
        }
        return good;
    }

    private void release() {
        if (recorder != null) recorder.release();
        recorder = null;
        surface = null;
        frame = null;
        try {
            if (file != null) file.close();
        } catch (IOException e) {
            Log.w(TAG, "Closing the video", e);
        }
        file = null;
    }

    private void discard() {
        if (entry != null) context.getContentResolver().delete(entry, null, null);
        if (oldStyleFile != null) oldStyleFile.delete();
        entry = null;
        oldStyleFile = null;
    }
}
