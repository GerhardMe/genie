package store.shell;

import android.content.Context;
import android.media.AudioManager;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;

/** genie.media: the phone's media volume, and media keys for whichever app played last (e.g. Spotify). */
final class MediaApi {
    private final Context ctx;

    MediaApi(Context ctx) {
        this.ctx = ctx;
    }

    /** Media volume (what the page's audio plays at), 0..1. */
    @JavascriptInterface
    public float volume() {
        AudioManager am = ctx.getSystemService(AudioManager.class);
        int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        return max <= 0 ? 0 : am.getStreamVolume(AudioManager.STREAM_MUSIC) / (float) max;
    }

    /** Sets the media volume, 0..1 (e.g. so an alarm is heard even if media was muted at night). */
    @JavascriptInterface
    public void setVolume(float level) {
        try {
            AudioManager am = ctx.getSystemService(AudioManager.class);
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(Math.max(0f, Math.min(1f, level)) * max), 0);
        } catch (RuntimeException ignored) {   // e.g. Do Not Disturb policy
        }
    }

    /** Presses a media key for whichever app last played: "play", "pause", "toggle", "next", "previous". */
    @JavascriptInterface
    public boolean key(String name) {
        int code;
        switch (name == null ? "" : name) {
            case "play": code = KeyEvent.KEYCODE_MEDIA_PLAY; break;
            case "pause": code = KeyEvent.KEYCODE_MEDIA_PAUSE; break;
            case "toggle": code = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE; break;
            case "next": code = KeyEvent.KEYCODE_MEDIA_NEXT; break;
            case "previous": code = KeyEvent.KEYCODE_MEDIA_PREVIOUS; break;
            default: return false;
        }
        try {
            AudioManager am = ctx.getSystemService(AudioManager.class);
            am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
            am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }
}
