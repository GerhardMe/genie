package store.shell;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.view.accessibility.AccessibilityEvent;

/**
 * The one thing Home needs an accessibility service for: opening the recent apps (the square button)
 * from the middle of the ring. It listens to nothing and reads nothing.
 */
public final class HomeAccess extends AccessibilityService {
    private static HomeAccess running;

    @Override
    protected void onServiceConnected() {
        running = this;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        running = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        running = null;
        super.onDestroy();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
    }

    @Override
    public void onInterrupt() {
    }

    /** Opens the recent apps; false if the service isn't turned on. */
    static boolean recents() {
        return running != null && running.performGlobalAction(GLOBAL_ACTION_RECENTS);
    }
}
