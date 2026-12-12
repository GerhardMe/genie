package store.shell;

import android.animation.TimeInterpolator;
import android.view.Choreographer;

/**
 * One value moving from one number to another, a step on every frame the screen draws (60 fps or
 * more), timed by the frame clock. With the phone's animations turned off it goes straight to the
 * end, as Android's own animators do.
 */
final class Tween implements Choreographer.FrameCallback {
    interface Step {
        /** done: the last step (the value is the target). */
        void at(float value, boolean done);
    }

    private final Step step;
    private TimeInterpolator ease;
    private float from, to, value;
    private long ms, start = -1;
    private boolean running;

    Tween(float value, Step step) {
        this.value = value;
        this.to = value;
        this.step = step;
    }

    float value() {
        return value;
    }

    float target() {
        return to;
    }

    boolean running() {
        return running;
    }

    /** From where it is now to target, in ms, eased. */
    void to(float target, long ms, TimeInterpolator ease) {
        cancel();
        from = value;
        to = target;
        this.ms = android.animation.ValueAnimator.areAnimatorsEnabled() ? ms : 0;
        this.ease = ease;
        start = -1;
        running = true;
        Choreographer.getInstance().postFrameCallback(this);
    }

    /** Straight there, no steps. */
    void set(float v) {
        cancel();
        value = to = v;
    }

    void cancel() {
        if (running) Choreographer.getInstance().removeFrameCallback(this);
        running = false;
    }

    @Override
    public void doFrame(long nanos) {
        if (!running) return;
        if (start < 0) start = nanos;
        float f = ms <= 0 ? 1 : Math.min(1, (nanos - start) / 1e6f / ms);
        value = from + (to - from) * (ease == null ? f : ease.getInterpolation(f));
        boolean done = f >= 1;
        if (done) {
            value = to;
            running = false;
        } else {
            Choreographer.getInstance().postFrameCallback(this);
        }
        step.at(value, done);
    }
}
