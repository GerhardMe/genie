package store.shell;

import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;

/** genie.device: battery, vibration and the flashlight. Every app has it; none of it needs asking. */
final class DeviceApi {
    private final MainActivity a;
    private String torchId;
    private int torchMax = 1;
    private boolean torchSearched, torchOn;

    DeviceApi(MainActivity activity) {
        a = activity;
    }

    /** Battery charge in percent (0-100), or -1 if unknown. */
    @JavascriptInterface
    public int battery() {
        BatteryManager bm = a.getSystemService(BatteryManager.class);
        int v = bm == null ? -1 : bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        return v < 0 || v > 100 ? -1 : v;
    }

    @JavascriptInterface
    public boolean charging() {
        BatteryManager bm = a.getSystemService(BatteryManager.class);
        return bm != null && bm.isCharging();
    }

    /** Vibrates for ms milliseconds (at most 5 s). False if the phone can't. */
    @JavascriptInterface
    public boolean vibrate(int ms) {
        try {
            Vibrator v = a.getSystemService(Vibrator.class);
            if (v == null || !v.hasVibrator()) return false;
            v.vibrate(VibrationEffect.createOneShot(Math.max(1, Math.min(ms, 5000)), VibrationEffect.DEFAULT_AMPLITUDE));
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** The flashlight: 0 = none, 1 = on/off only, n > 1 = dimmable in n steps (Android 13+). */
    @JavascriptInterface
    public int torchLevels() {
        return torchCamera() == null ? 0 : torchMax;
    }

    /** Sets the flashlight: 0 is off, 1..torchLevels() is on at that strength. False if it failed. */
    @JavascriptInterface
    public boolean torch(int level) {
        String id = torchCamera();
        if (id == null) return false;
        try {
            CameraManager cm = a.getSystemService(CameraManager.class);
            if (level > 0 && torchMax > 1 && Build.VERSION.SDK_INT >= 33) {
                cm.turnOnTorchWithStrengthLevel(id, Math.min(level, torchMax));
            } else {
                cm.setTorchMode(id, level > 0);
            }
            torchOn = level > 0;
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** The app is closing: never leave the flashlight on behind it. */
    void torchOff() {
        if (!torchOn || torchId == null) return;
        try {
            a.getSystemService(CameraManager.class).setTorchMode(torchId, false);
        } catch (Exception ignored) {
        }
    }

    /** The back camera with a flash, found once. No permission is needed to switch its torch. */
    private synchronized String torchCamera() {
        if (torchSearched) return torchId;
        torchSearched = true;
        try {
            CameraManager cm = a.getSystemService(CameraManager.class);
            for (String id : cm.getCameraIdList()) {
                CameraCharacteristics c = cm.getCameraCharacteristics(id);
                if (!Boolean.TRUE.equals(c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) continue;
                Integer facing = c.get(CameraCharacteristics.LENS_FACING);
                if (torchId != null && (facing == null || facing != CameraCharacteristics.LENS_FACING_BACK)) continue;
                torchId = id;
                torchMax = 1;
                if (Build.VERSION.SDK_INT >= 33) {
                    Integer max = c.get(CameraCharacteristics.FLASH_INFO_STRENGTH_MAXIMUM_LEVEL);
                    if (max != null && max > 1) torchMax = max;
                }
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) break;
            }
        } catch (Exception e) {
            torchId = null;
        }
        return torchId;
    }
}
