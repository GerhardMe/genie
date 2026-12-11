package store.shell;

import android.appwidget.AppWidgetHost;
import android.appwidget.AppWidgetHostView;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Context;
import android.view.MotionEvent;
import android.view.ViewConfiguration;

/**
 * A widget on the home page. Widgets take the touches on their buttons, so a long press is
 * watched for here (as launchers do) and handed to the home screen: then it can be moved or removed.
 */
final class WidgetView extends AppWidgetHostView {
    /** The host: makes WidgetViews instead of plain AppWidgetHostViews. */
    static final class Host extends AppWidgetHost {
        Host(Context c, int id) {
            super(c, id);
        }

        @Override
        protected AppWidgetHostView onCreateView(Context c, int id, AppWidgetProviderInfo info) {
            return new WidgetView(c);
        }
    }

    private final Runnable longPress = this::fireLongPress;
    private boolean fired;
    private float downX, downY;
    private final int slop;
    private int lastW = -1, lastH = -1;

    WidgetView(Context c) {
        super(c);
        slop = ViewConfiguration.get(c).getScaledTouchSlop();
        setLongClickable(true);
    }

    private void fireLongPress() {
        if (getParent() != null && isAttachedToWindow()) {
            fired = true;
            performLongClick();
        }
    }

    private void track(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                fired = false;
                downX = e.getX();
                downY = e.getY();
                removeCallbacks(longPress);
                postDelayed(longPress, ViewConfiguration.getLongPressTimeout());
                break;
            case MotionEvent.ACTION_MOVE:
                if (Math.hypot(e.getX() - downX, e.getY() - downY) > slop) removeCallbacks(longPress);
                break;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(longPress);
                break;
            default:
        }
    }

    @Override
    public boolean onInterceptTouchEvent(MotionEvent e) {
        track(e);
        return fired;
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        track(e);
        return true;
    }

    /** Tells the widget its size (in dp), when it changed: widgets like Time's clocks draw to fit it. */
    @SuppressWarnings("deprecation")
    void sizeChanged(float density) {
        int w = Math.round(getWidth() / density), h = Math.round(getHeight() / density);
        if (w <= 0 || h <= 0 || (w == lastW && h == lastH)) return;
        lastW = w;
        lastH = h;
        updateAppWidgetSize(null, w, h, w, h);
    }
}
