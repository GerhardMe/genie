package store.genie;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Background check every 15 minutes: installs updates silently where Android allows it,
 * and notifies about new apps and updates that need a tap.
 */
public class UpdateJob extends JobService {
    private static final int JOB_ID = 2;
    private static final long INTERVAL = 15 * 60 * 1000L; // the minimum Android allows

    static void schedule(Context ctx) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        JobInfo pending = js.getPendingJob(JOB_ID);
        if (pending != null && pending.getIntervalMillis() == INTERVAL) return;
        js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(ctx, UpdateJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(INTERVAL)
                .setPersisted(true)
                .build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Store.IO.execute(() -> {
            try {
                check(this);
            } catch (Exception ignored) {
                // offline or site down: try again next period
            }
            jobFinished(params, false);
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    static void check(Context ctx) throws Exception {
        Store.Index idx = Store.fetch(ctx);
        SharedPreferences p = Store.prefs(ctx);

        // New apps since the last check (nothing to report on the very first run).
        Set<String> seen = new HashSet<>(p.getStringSet("seen", new HashSet<>()));
        boolean firstRun = !p.contains("seen");
        List<String> fresh = new ArrayList<>();
        Set<String> all = new HashSet<>();
        for (Store.App a : idx.apps) {
            all.add(a.id);
            if (!seen.contains(a.id)) fresh.add(a.name);
        }
        p.edit().putStringSet("seen", all).apply();
        if (!firstRun && !fresh.isEmpty() && !MainActivity.visible) {
            Notify.newApps(ctx, String.join(", ", fresh), fresh.size());
        }

        // Updates: silent where Genie is the installer of record, otherwise notify.
        int needTap = 0;
        for (Store.App a : idx.apps) {
            long have = Store.installedVersion(ctx, a.id);
            if (have < 0 || have >= a.versionCode) continue;
            if (Store.installedByUs(ctx, a.id)) {
                Installer.install(ctx, a, true);
            } else {
                needTap++;
            }
        }
        if (idx.self != null && Store.installedVersion(ctx, ctx.getPackageName()) < idx.self.versionCode) needTap++;
        if (needTap > 0 && !MainActivity.visible) Notify.updatesAvailable(ctx, needTap);
    }
}
