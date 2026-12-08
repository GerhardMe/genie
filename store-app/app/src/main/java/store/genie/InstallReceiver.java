package store.genie;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Receives the result of an install session from Android. */
public class InstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String id = intent.getStringExtra(Installer.EXTRA_ID);
        String name = intent.getStringExtra(Installer.EXTRA_NAME);
        boolean background = intent.getBooleanExtra(Installer.EXTRA_BACKGROUND, false);
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (id == null) return;

        switch (status) {
            case PackageInstaller.STATUS_PENDING_USER_ACTION: {
                // Android wants the user to confirm (first install, or Genie isn't the installer of record).
                Intent confirm = android.os.Build.VERSION.SDK_INT >= 33
                        ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                        : legacyIntent(intent);
                if (confirm != null && MainActivity.visible) {
                    Store.setBusy(id, "Waiting for confirmation…");
                    confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(confirm);
                } else {
                    Store.setBusy(id, null);
                    Notify.needsConfirmation(ctx, name);
                }
                break;
            }
            case PackageInstaller.STATUS_SUCCESS:
                Store.setBusy(id, null);
                if (background) Notify.updated(ctx, name);
                break;
            case PackageInstaller.STATUS_FAILURE_ABORTED:
                Store.setBusy(id, null); // user tapped Cancel
                break;
            default: {
                String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                Store.setError(id, "Install failed" + (msg != null ? ": " + msg : ""));
                if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
                    Store.setError(id, "Install failed: an app with this name but a different key is installed. Uninstall it first.");
                }
            }
        }
    }

    @SuppressWarnings("deprecation")
    private static Intent legacyIntent(Intent i) {
        return i.getParcelableExtra(Intent.EXTRA_INTENT);
    }
}
