package com.homeroads.dronear;

import android.content.Context;
import android.graphics.SurfaceTexture;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.TextureView;

import com.homeroads.dronear.core.Geo;
import com.homeroads.dronear.core.Pose;
import com.homeroads.dronear.core.PoseBuffer;

import dji.common.battery.BatteryState;
import dji.common.error.DJIError;
import dji.common.error.DJISDKError;
import dji.common.flightcontroller.FlightControllerState;
import dji.common.flightcontroller.LocationCoordinate3D;
import dji.common.gimbal.GimbalState;
import dji.common.model.LocationCoordinate2D;
import dji.sdk.base.BaseComponent;
import dji.sdk.base.BaseProduct;
import dji.sdk.battery.Battery;
import dji.sdk.camera.VideoFeeder;
import dji.sdk.codec.DJICodecManager;
import dji.sdk.flightcontroller.FlightController;
import dji.sdk.gimbal.Gimbal;
import dji.sdk.products.Aircraft;
import dji.sdk.sdkmanager.DJISDKInitEvent;
import dji.sdk.sdkmanager.DJISDKManager;

/**
 * Everything that talks to DJI. It only listens: this app never sends a flight command, so the
 * person flies with the sticks as usual.
 */
final class DroneLink implements DJISDKManager.SDKManagerCallback, TextureView.SurfaceTextureListener {
    interface Listener {
        void onLinkStatus(String message);
        void onTakeoffPoint(double lat, double lon);
        void onVideoSize(int width, int height);
    }

    final PoseBuffer poses = new PoseBuffer();
    // Written by DJI's threads, read by the screen.
    volatile int batteryPercent = -1;
    volatile int satellites;
    volatile boolean connected;
    volatile double homeDistance = Double.NaN;

    private final Context context;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean closed;

    private volatile double gimbalYaw = Double.NaN, gimbalPitch, gimbalRoll, gimbalFromNose;
    private volatile double droneYaw, lat = Double.NaN, lon, height;
    private double takeoffLat = Double.NaN, takeoffLon;

    // Main thread only, apart from "codec", which DJI's video thread reads.
    private SurfaceTexture surface;
    private int surfaceWidth, surfaceHeight;
    private volatile DJICodecManager codec;
    private boolean listeningToVideo;

    DroneLink(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
    }

    void start(String appKey) {
        status("Checking the App Key with DJI…");
        DJISDKManager.setAppKey(appKey);
        DJISDKManager.getInstance().registerApp(context, this);
    }

    void close() {
        closed = true;
        main.removeCallbacksAndMessages(null);
        BaseProduct product = DJISDKManager.getInstance().getProduct();
        if (product instanceof Aircraft) {
            FlightController fc = ((Aircraft) product).getFlightController();
            if (fc != null) fc.setStateCallback(null);
        }
        if (product != null) {
            if (product.getGimbal() != null) product.getGimbal().setStateCallback(null);
            if (product.getBattery() != null) product.getBattery().setStateCallback(null);
        }
        stopVideo();
        DJISDKManager.getInstance().stopConnectionToProduct();
    }

    private void status(final String message) {
        main.post(new Runnable() {
            @Override public void run() {
                if (!closed) listener.onLinkStatus(message);
            }
        });
    }

    // --- Registration and connection ---

    @Override public void onRegister(DJIError result) {
        if (closed) return;
        if (result == DJISDKError.REGISTRATION_SUCCESS) {
            status("Plug the remote controller into the phone and switch on the drone.");
            DJISDKManager.getInstance().startConnectionToProduct();
        } else {
            status("DJI did not accept the App Key: "
                    + (result == null ? "unknown reason" : result.getDescription())
                    + " The first start needs internet.");
        }
    }

    @Override public void onProductConnect(BaseProduct product) { attach(); }

    @Override public void onProductChanged(BaseProduct product) { attach(); }

    @Override public void onComponentChange(BaseProduct.ComponentKey key, BaseComponent before,
                                            BaseComponent now) {
        attach();
    }

    @Override public void onProductDisconnect() {
        connected = false;
        poses.clear();
        gimbalYaw = Double.NaN;
        lat = Double.NaN;
        status("Drone disconnected. Waiting for it…");
    }

    @Override public void onInitProcess(DJISDKInitEvent event, int total) {}

    @Override public void onDatabaseDownloadProgress(long current, long total) {}

    /** Parts of the drone appear one by one, so this runs again each time something changes. */
    private void attach() {
        main.post(new Runnable() {
            @Override public void run() {
                if (closed) return;
                BaseProduct product = DJISDKManager.getInstance().getProduct();
                if (!(product instanceof Aircraft) || !product.isConnected()) return;
                FlightController fc = ((Aircraft) product).getFlightController();
                if (fc != null) fc.setStateCallback(onFlight);
                Gimbal gimbal = product.getGimbal();
                if (gimbal != null) gimbal.setStateCallback(onGimbal);
                Battery battery = product.getBattery();
                if (battery != null) battery.setStateCallback(onBattery);
                if (!connected) {
                    connected = true;
                    listener.onLinkStatus(null);
                }
                startVideo();
            }
        });
    }

    // --- Position and camera direction ---

    private final FlightControllerState.Callback onFlight = new FlightControllerState.Callback() {
        @Override public void onUpdate(FlightControllerState state) {
            satellites = state.getSatelliteCount();
            droneYaw = state.getAttitude().yaw;
            LocationCoordinate3D here = state.getAircraftLocation();
            if (here == null || !valid(here.getLatitude(), here.getLongitude())) return;
            height = here.getAltitude();
            lon = here.getLongitude();
            lat = here.getLatitude();
            LocationCoordinate2D home = state.getHomeLocation();
            boolean homeKnown = home != null && valid(home.getLatitude(), home.getLongitude());
            homeDistance = homeKnown
                    ? Geo.distance(home.getLatitude(), home.getLongitude(), lat, lon) : Double.NaN;
            // DJI measures height from where the motors started. Home can be moved in flight, so it
            // is only a stand-in for when the app was opened after take-off.
            if (!state.areMotorsOn()) takeoffAt(lat, lon);
            else if (Double.isNaN(takeoffLat) && homeKnown) takeoffAt(home.getLatitude(), home.getLongitude());
            addPose();
        }
    };

    private final GimbalState.Callback onGimbal = new GimbalState.Callback() {
        @Override public void onUpdate(GimbalState state) {
            gimbalPitch = state.getAttitudeInDegrees().getPitch();
            gimbalRoll = state.getAttitudeInDegrees().getRoll();
            gimbalFromNose = state.getYawRelativeToAircraftHeading();
            gimbalYaw = state.getAttitudeInDegrees().getYaw();
            addPose();
        }
    };

    private final BatteryState.Callback onBattery = new BatteryState.Callback() {
        @Override public void onUpdate(BatteryState state) {
            batteryPercent = state.getChargeRemainingInPercent();
        }
    };

    private synchronized void addPose() {
        if (Double.isNaN(lat) || Double.isNaN(gimbalYaw)) return;
        poses.add(new Pose(SystemClock.uptimeMillis(), lat, lon, height,
                Geo.cameraYaw(gimbalYaw, droneYaw, gimbalFromNose), gimbalPitch, gimbalRoll));
    }

    private void takeoffAt(final double newLat, final double newLon) {
        // GPS wanders a little while parked; do not rebuild the labels for that.
        if (!Double.isNaN(takeoffLat) && Geo.distance(takeoffLat, takeoffLon, newLat, newLon) < 8) return;
        takeoffLat = newLat;
        takeoffLon = newLon;
        main.post(new Runnable() {
            @Override public void run() {
                if (!closed) listener.onTakeoffPoint(newLat, newLon);
            }
        });
    }

    private static boolean valid(double lat, double lon) {
        return !Double.isNaN(lat) && !Double.isNaN(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
                && !(Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6);
    }

    // --- Video ---

    private final VideoFeeder.VideoDataListener onVideo = new VideoFeeder.VideoDataListener() {
        @Override public void onReceive(byte[] data, int size) {
            DJICodecManager c = codec;
            if (c != null) c.sendDataToDecoder(data, size);
        }
    };

    private void startVideo() {
        if (surface == null || !connected) return;
        if (codec == null) {
            DJICodecManager c = new DJICodecManager(context, surface, surfaceWidth, surfaceHeight);
            c.setOnVideoSizeChangedListener(new DJICodecManager.OnVideoSizeChangedListener() {
                @Override public void onVideoSizeChanged(final int w, final int h) {
                    main.post(new Runnable() {
                        @Override public void run() {
                            if (!closed && w > 0 && h > 0) listener.onVideoSize(w, h);
                        }
                    });
                }
            });
            codec = c;
        }
        VideoFeeder.VideoFeed feed = VideoFeeder.getInstance() == null
                ? null : VideoFeeder.getInstance().getPrimaryVideoFeed();
        if (!listeningToVideo && feed != null) listeningToVideo = feed.addVideoDataListener(onVideo);
    }

    private void stopVideo() {
        if (listeningToVideo && VideoFeeder.getInstance() != null) {
            VideoFeeder.getInstance().getPrimaryVideoFeed().removeVideoDataListener(onVideo);
        }
        listeningToVideo = false;
        DJICodecManager c = codec;
        codec = null;
        if (c != null) {
            c.cleanSurface();
            c.destroyCodec();
        }
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture s, int width, int height) {
        surface = s;
        surfaceWidth = width;
        surfaceHeight = height;
        startVideo();
    }

    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s, int width, int height) {
        surfaceWidth = width;
        surfaceHeight = height;
        if (codec != null) codec.onSurfaceSizeChanged(width, height, 0);
    }

    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s) {
        stopVideo();
        surface = null;
        return true;
    }

    @Override public void onSurfaceTextureUpdated(SurfaceTexture s) {}
}
