package store.shell;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** "TV" in the share menu of any app: the link in what was shared opens on the TV, and the app you were in stays. */
public class ShareActivity extends Activity {
    private static final Pattern LINK = Pattern.compile("https?://[^\\s<>\"]+");

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String text = getIntent().getStringExtra(Intent.EXTRA_TEXT);
        Matcher m = LINK.matcher(text == null ? "" : text);
        if (!m.find()) {
            done("There is no link in that");
        } else if (!Lab.paired(this)) {
            startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            done("Pair with the TV first");
        } else {
            String url = m.group();
            new Thread(() -> {
                String said;
                try {
                    Lab.Answer a = Lab.call(getApplicationContext(), "/open", new JSONObject().put("url", url).toString());
                    said = a.code == 200 ? "Opening on the TV" : a.error();
                } catch (JSONException e) {
                    said = "That link can't be sent";
                }
                String s = said;
                runOnUiThread(() -> done(s));
            }).start();
        }
    }

    private void done(String text) {
        Toast.makeText(getApplicationContext(), text, Toast.LENGTH_SHORT).show();
        finish();
    }
}
