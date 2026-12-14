package store.shell;

import android.app.Activity;
import android.app.ActivityOptions;
import android.app.AlertDialog;
import android.app.WallpaperManager;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.ContextThemeWrapper;
import android.view.Gravity;
import android.view.Menu;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.animation.DecelerateInterpolator;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.BaseAdapter;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.GridView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.Collator;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The home screen: one page of apps and widgets on the wallpaper, a drawer with every app that is
 * pulled up from anywhere (search, and the way to Settings), and a swipe down for the notifications.
 * Long-press an app or widget to move it (drag) or for its menu; long-press the empty page for
 * widgets, wallpaper and settings. Everything native: no WebView, nothing running when not shown.
 */
public final class Home extends Activity implements RingView.Opener, Fan.Listener {
    private static final int HOST_ID = 1024, REQ_BIND = 1, REQ_CONFIG = 2;

    /** Something on the home page: an app (cn) or a widget (widget id), at x,y covering w x h cells. */
    static final class Item {
        ComponentName cn;
        int widget = -1;
        int x, y, w = 1, h = 1;
        View view;

        boolean ring;   // the ring of categories

        boolean isWidget() {
            return widget >= 0;
        }

        /** Covers several cells (a widget or the ring): moved by its corner, resizable. */
        boolean big() {
            return widget >= 0 || ring;
        }
    }

    private Look look;
    private float density;
    private int iconSize, slop;
    private List<AppTile.App> apps = new ArrayList<>();
    private final Map<String, AppTile.App> byKey = new HashMap<>();
    private final List<AppTile.App> shown = new ArrayList<>();
    private List<Item> items = new ArrayList<>();
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private int loadGen;

    private Root root;
    private HomeGrid grid;
    private RingView ring;
    private Gear gear, widgetsBtn;
    private View searchLine;
    private LinearLayout drawer, updateRow;
    private View grabberView;
    private EditText search;
    private TextView updateText, updateGo, updateX;
    private GridView list;
    private final Adapter adapter = new Adapter();
    private View anchor;
    private float progress;   // drawer: 0 closed .. 1 open
    private final Tween anim = new Tween(0, (v, done) -> {
        setProgress(v);
        if (done && v == 0) {   // closed: the list as new
            hideKeyboard();
            if (search.length() > 0) search.setText("");
            list.setSelection(0);
        }
    });
    private int insetTop, insetBottom;

    private WidgetView.Host host;
    private final Map<Integer, View> widgetViews = new HashMap<>();   // kept across rebuilds of the page
    private AppWidgetManager awm;
    private int pendingWidget = -1, pendingX, pendingY;
    private boolean pendingTop;   // the pending widget is the clock Home starts with: across the top
    private AppWidgetProviderInfo pendingInfo;

    // a long press, then maybe a drag
    private Item pressItem;
    private View pressView;
    private boolean pressFromDrawer, dragging, cancelSent, targetOk;
    private float lastX, lastY, pressX, pressY, offX, offY;
    private int targetX, targetY;
    private int targetCat = -1;   // dragging an app over a ring category: dropping puts it in that category
    private ImageView floater;
    private final int[] rootLoc = new int[2];
    private PopupMenu popup;

    // the ring: which apps are in each category (worked out with the app list), and the open circle of apps
    private Map<String, List<AppTile.App>> catApps = new HashMap<>();
    private int catsRev = -1;
    private Fan fan;
    private boolean fanTaken;   // the open circle has the current gesture (the views under it were told to let go)

    private final BroadcastReceiver packages = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            boolean gone = Intent.ACTION_PACKAGE_REMOVED.equals(i.getAction())
                    && !i.getBooleanExtra(Intent.EXTRA_REPLACING, false);
            Uri data = i.getData();
            if (gone && data != null) removePackage(data.getSchemeSpecificPart());
            loadApps();
        }
    };
    private final WallpaperManager.OnColorsChangedListener wallpaperColors = (colors, which) -> refreshLook();

    // ------------------------------------------------------------------ setup

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        density = getResources().getDisplayMetrics().density;
        slop = ViewConfiguration.get(this).getScaledTouchSlop();
        look = Look.load(this);
        awm = AppWidgetManager.getInstance(this);
        host = new WidgetView.Host(getApplicationContext(), HOST_ID);
        buildViews();
        loadItems();
        if (items.removeIf(it -> it.ring)) save();   // the ring was an item on the page once; now it has its own place
        style();
        rebuildHome();
        setContentView(root);

        IntentFilter f = new IntentFilter();
        f.addAction(Intent.ACTION_PACKAGE_ADDED);
        f.addAction(Intent.ACTION_PACKAGE_REMOVED);
        f.addAction(Intent.ACTION_PACKAGE_CHANGED);
        f.addAction(Intent.ACTION_PACKAGE_REPLACED);
        f.addDataScheme("package");
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(packages, f, Context.RECEIVER_EXPORTED);
        else registerReceiver(packages, f);
        try {
            WallpaperManager.getInstance(this).addOnColorsChangedListener(wallpaperColors, main);
        } catch (RuntimeException ignored) {
        }
    }

    @Override
    protected void onDestroy() {
        HomeNotices.onChange(null);
        unregisterReceiver(packages);
        try {
            WallpaperManager.getInstance(this).removeOnColorsChangedListener(wallpaperColors);
        } catch (RuntimeException ignored) {
        }
        worker.shutdownNow();
        super.onDestroy();
    }

    @Override
    protected void onStart() {
        super.onStart();
        ring.playIntro();   // coming home: the ring draws itself
        try {
            host.startListening();
        } catch (RuntimeException ignored) {
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        HomeNotices.rebind(this);   // the beads need the listener running
        main.post(this::firstRun);
        refreshNotes();
        refreshLook();
        checkUpdate();
        if (Cats.rev(this) != catsRev) {   // categories changed (Settings, or the drawer's menu)
            loadCats();
            rebuildHome();
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        try {
            host.stopListening();
        } catch (RuntimeException ignored) {
        }
        endPress(false);
        fan.close();
        anim.cancel();
        setProgress(0);   // back home: the page, not the drawer
        search.setText("");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Home pressed while home: close whatever is open
        if (popup != null) popup.dismiss();
        endResize();
        fan.close();
        if (progress > 0) animateTo(0);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (resizing != null) endResize();
        else if (fan.isOpen()) fan.close();
        else if (progress > 0) animateTo(0);   // a home screen never closes
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        refreshLook();
    }

    /** No navigation buttons on the home screen: the ring's middle is the recent apps; a swipe from the edge shows them for a moment. */
    @SuppressWarnings("deprecation")
    private static final int NO_NAV = View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;

    private int dp(float v) {
        return Math.round(v * density);
    }

    @SuppressWarnings("deprecation")
    private void buildViews() {
        root = new Root(this);
        root.setOnApplyWindowInsetsListener((v, ins) -> {
            insetTop = ins.getSystemWindowInsetTop();
            insetBottom = ins.getSystemWindowInsetBottom();
            pad();
            return ins;
        });

        grid = new HomeGrid(this);
        grid.onLaidOut = this::afterLayout;
        root.addView(grid, new FrameLayout.LayoutParams(-1, -1));

        ring = new RingView(this, this);
        ring.setLongClickable(false);   // the page has no menu of its own
        root.addView(ring, new FrameLayout.LayoutParams(0, 0, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));


        anchor = new View(this);
        root.addView(anchor, new FrameLayout.LayoutParams(1, 1));

        // the list of all apps: a card of paper over the page (as Fishtank's), not the whole screen
        drawer = new LinearLayout(this);
        drawer.setOrientation(LinearLayout.VERTICAL);
        drawer.setClickable(true);   // touches on it don't reach the page below
        drawer.setElevation(dp(14));
        drawer.setClipToOutline(true);
        View grabber = new View(this);   // a short line at its top: it can be pulled
        grabberView = grabber;
        LinearLayout.LayoutParams gp = new LinearLayout.LayoutParams(dp(36), Math.max(2, dp(2.5f)));
        gp.gravity = Gravity.CENTER_HORIZONTAL;
        gp.topMargin = dp(10);
        drawer.addView(grabber, gp);

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        search = new EditText(this);
        search.setHint("Search");
        search.setSingleLine(true);
        search.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        search.setImeOptions(EditorInfo.IME_ACTION_GO);
        search.setTextSize(18);
        search.setTypeface(Look.serif(this, false));
        search.setBackground(null);
        search.setPadding(dp(4), 0, dp(4), 0);
        search.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {
            }

            @Override
            public void onTextChanged(CharSequence s, int a, int b, int c) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                filter();
            }
        });
        search.setOnEditorActionListener((v, action, e) -> {
            if (!shown.isEmpty()) launch(shown.get(0), list.getChildCount() > 0 ? list.getChildAt(0) : v);
            return true;
        });
        TextView close = new TextView(this);   // back: every menu has one
        close.setText("\u2039");
        close.setTextSize(26);
        close.setTypeface(Look.serif(this, false));
        close.setTextColor(look.text);
        close.setGravity(Gravity.CENTER);
        close.setContentDescription("Back");
        close.setOnClickListener(v -> animateTo(0));
        bar.addView(close, new LinearLayout.LayoutParams(dp(40), dp(48)));
        bar.addView(search, new LinearLayout.LayoutParams(0, dp(52), 1));
        widgetsBtn = new Gear(this, true);
        widgetsBtn.setContentDescription("Add a widget");
        widgetsBtn.setOnClickListener(v -> widgetPicker(-1, -1));
        bar.addView(widgetsBtn, new LinearLayout.LayoutParams(dp(48), dp(48)));
        gear = new Gear(this, false);
        gear.setContentDescription("Settings");
        gear.setOnClickListener(v -> startActivity(new Intent(this, HomeSettings.class)));
        bar.addView(gear, new LinearLayout.LayoutParams(dp(48), dp(48)));
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(-1, -2);
        bp.setMargins(dp(20), dp(10), dp(12), 0);
        drawer.addView(bar, bp);
        searchLine = new View(this);   // a hairline under the search, in place of a box
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, Math.max(1, dp(1)));
        lp.setMargins(dp(20), 0, dp(20), dp(14));
        drawer.addView(searchLine, lp);

        updateRow = new LinearLayout(this);
        updateRow.setGravity(Gravity.CENTER_VERTICAL);
        updateRow.setPadding(dp(18), dp(6), dp(6), dp(6));
        updateText = new TextView(this);
        updateText.setText("Home has an update");
        updateText.setTextSize(15);
        updateText.setTypeface(Look.serif(this, false));
        updateRow.addView(updateText, new LinearLayout.LayoutParams(0, -2, 1));
        updateGo = pill("Update");
        updateGo.setOnClickListener(v -> Genie.openStore(this, true));
        updateRow.addView(updateGo, new LinearLayout.LayoutParams(-2, dp(40)));
        updateX = new TextView(this);
        updateX.setText("×");
        updateX.setTextSize(20);
        updateX.setGravity(Gravity.CENTER);
        updateX.setContentDescription("Not now");
        updateRow.addView(updateX, new LinearLayout.LayoutParams(dp(44), dp(44)));
        updateRow.setVisibility(View.GONE);
        LinearLayout.LayoutParams up = new LinearLayout.LayoutParams(-1, -2);
        up.setMargins(dp(16), 0, dp(16), dp(8));
        drawer.addView(updateRow, up);

        list = new GridView(this);
        list.setNumColumns(look.cols);
        list.setAdapter(adapter);
        list.setSelector(new ColorDrawable(0));
        list.setClipToPadding(false);
        list.setVerticalScrollBarEnabled(false);
        list.setOverScrollMode(View.OVER_SCROLL_NEVER);
        list.setOnScrollListener(new android.widget.AbsListView.OnScrollListener() {
            @Override
            public void onScrollStateChanged(android.widget.AbsListView v, int state) {
                if (state != SCROLL_STATE_IDLE) hideKeyboard();
            }

            @Override
            public void onScroll(android.widget.AbsListView v, int first, int count, int total) {
            }
        });
        drawer.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(drawer, new FrameLayout.LayoutParams(-1, 0, Gravity.BOTTOM));
        drawer.setVisibility(View.INVISIBLE);
        fan = new Fan(this, this);
        HomeNotices.onChange(() -> {   // a notification comes or goes: the beads on the ring and the dots in an open circle follow
            fan.invalidate();
            refreshNotes();
        });
        root.addView(fan, new FrameLayout.LayoutParams(-1, -1));

        root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | NO_NAV);
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (b - t != ob - ot) setProgress(progress);
        });
    }

    private TextView pill(String label) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextSize(14);
        t.setTypeface(Look.serif(this, false));
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(18), 0, dp(18), 0);
        return t;
    }

    /** The ring: centred, as far from the bottom as from the sides (its size is its place); the page above it. */
    private void pad() {
        int side = dp(8);
        int w = root.getWidth() > 0 ? root.getWidth() : getResources().getDisplayMetrics().widthPixels;
        int d = Math.round(w * look.ring(w, density)), m = (w - d) / 2;
        FrameLayout.LayoutParams rp = (FrameLayout.LayoutParams) ring.getLayoutParams();
        if (rp.width != d || rp.bottomMargin != m) {   // no navigation bar: as far from the bottom as from the sides
            rp.width = d;
            rp.height = d;
            rp.bottomMargin = m;
            ring.setLayoutParams(rp);
        }
        int top = insetTop + dp(8), bottom = m + d + dp(4);
        grid.setPadding(side, top, side, bottom);
        // as many rows as fit above the ring, the cells about as tall as wide
        int h = root.getHeight() > 0 ? root.getHeight() : getResources().getDisplayMetrics().heightPixels;
        float cell = (w - 2f * side) / look.cols;
        int rows = Math.max(1, Math.min(10, (int) ((h - top - bottom) / (cell * (look.labels ? 1.15f : 1f)))));
        if (rows != look.rows && root.getHeight() > 0) {
            look.rows = rows;
            look.save(this);
            grid.rows = rows;
            root.post(() -> {
                reflow();
                rebuildHome();
            });
        }
        // as Anthill's: the full width, from a little below the status bar down to the bottom, the
        // navigation buttons over its foot
        FrameLayout.LayoutParams sheet = (FrameLayout.LayoutParams) drawer.getLayoutParams();
        int sheetH = h - insetTop - dp(28);
        if (sheet.height != sheetH) {
            sheet.height = sheetH;
            sheet.leftMargin = 0;
            sheet.rightMargin = 0;
            sheet.bottomMargin = 0;
            drawer.setLayoutParams(sheet);
        }
        list.setPadding(dp(8), 0, dp(8), insetBottom + dp(12));
    }

    /** Colours from the look: drawer, search, buttons, labels, the system bars' icons. */
    private void style() {
        GradientDrawable card = new GradientDrawable();   // rounded at the top only
        card.setColor(look.panelSolid);
        float r = 22 * density;
        card.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
        drawer.setBackground(card);
        grabberView.setBackground(round((look.text & 0x00FFFFFF) | 0x55000000, 2));
        search.setTextColor(look.text);
        search.setHintTextColor(look.subtext);
        gear.setColor(look.text);
        widgetsBtn.setColor(look.text);
        searchLine.setBackgroundColor((look.text & 0x00FFFFFF) | 0x40000000);
        updateRow.setBackground(round(look.field, 16));
        updateText.setTextColor(look.text);
        updateGo.setTextColor(look.panelSolid);
        updateGo.setBackground(round(look.accent, 20));
        updateX.setTextColor(look.subtext);
        list.setNumColumns(look.cols);
        grid.cols = look.cols;
        grid.rows = look.rows;
        bars();
    }

    private GradientDrawable round(int color, float radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radiusDp * density);
        return g;
    }

    /** Status and navigation bar icons: dark on a light wallpaper or an open light drawer. */
    @SuppressWarnings("deprecation")
    private void bars() {
        // the status bar is always over the wallpaper; the navigation buttons show only with all apps
        // open, over its paper
        boolean open = progress > 0.5f;
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | (open ? 0 : NO_NAV);
        if (look.darkHomeText) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (open ? !look.dark : look.darkHomeText) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        if (root.getSystemUiVisibility() != flags) root.setSystemUiVisibility(flags);
    }

    // ------------------------------------------------------------------ the look

    /** Settings (or the system's dark mode, or the wallpaper) may have changed the look. */
    private void refreshLook() {
        Look l = Look.load(this);
        boolean gridChanged = l.cols != look.cols || l.rows != look.rows;
        boolean iconsChanged = !l.iconKey().equals(look.iconKey()) || l.labels != look.labels;
        if (l.pageKey().equals(look.pageKey()) && !apps.isEmpty()) return;
        look = l;
        style();
        if (gridChanged) reflow();
        if (iconsChanged || apps.isEmpty()) loadApps();
        rebuildHome();
        adapter.notifyDataSetChanged();
    }

    /** After the page is laid out: the icon size follows the cell size; widgets learn their size. */
    private void afterLayout() {
        float cw = grid.cellW(), ch = grid.cellH();
        if (cw > 0 && ch > 0) {
            float text = look.labels ? dp(12) * 1.2f + dp(6) : 0;
            int size = Math.round(Math.min(Math.min(cw * 0.64f, ch - text - dp(14)), dp(60)));
            size = Math.max(size, dp(28));
            if (size != iconSize) {
                iconSize = size;
                loadApps();
            }
        }
        for (int i = 0; i < grid.getChildCount(); i++) {
            View v = grid.getChildAt(i);
            if (v instanceof WidgetView) ((WidgetView) v).sizeChanged(density);
        }
        if (cw > 0 && ch > 0) main.post(this::firstRun);   // after the rows have settled
    }

    /** What Home sets up by itself at first: Time's clock on the page, then notifications on the ring. */
    private void firstRun() {
        if (grid.cellW() <= 0 || isFinishing()) return;
        placeClock();
        if (pendingWidget < 0) askNotes();   // not while Android asks about the clock
    }

    /**
     * Notifications on the ring are on from the start, as far as Home can make them: Android lets only the
     * owner allow notification access, so the first time Home opens its switch for them, once.
     */
    private void askNotes() {
        if (prefs().getBoolean("notesAsked", false)) return;
        prefs().edit().putBoolean("notesAsked", true).apply();
        if (HomeNotices.allowed(this)) return;
        Toast.makeText(this, "Allow notification access: notifications show on the ring", Toast.LENGTH_LONG).show();
        HomeNotices.openSettings(this);
    }

    /** Time's digital clock, the widget Home starts with. */
    private static final String CLOCK_PKG = "io.github.gerhardme.time", CLOCK_CLASS = "store.shell.ClockWidget";

    /**
     * Once: Time's digital clock goes across the top of the page (as soon as Time is installed). Android
     * asks the owner the first time whether Home may add widgets; declined, it isn't asked again.
     */
    private void placeClock() {
        if (prefs().getBoolean("clockPlaced", false) || pendingWidget >= 0 || grid.cellW() <= 0) return;
        AppWidgetProviderInfo clock = null;
        try {
            for (AppWidgetProviderInfo p : awm.getInstalledProviders()) {
                if (CLOCK_PKG.equals(p.provider.getPackageName()) && CLOCK_CLASS.equals(p.provider.getClassName())) clock = p;
            }
        } catch (RuntimeException ignored) {
        }
        if (clock == null) return;   // Time isn't installed (yet): when it is
        prefs().edit().putBoolean("clockPlaced", true).apply();
        for (Item it : items) {   // already there (the owner put it there)
            AppWidgetProviderInfo info = it.isWidget() ? awm.getAppWidgetInfo(it.widget) : null;
            if (info != null && clock.provider.equals(info.provider)) return;
        }
        pendingTop = true;
        pickWidget(clock, 0, 0);
    }

    /** Room for w x h cells across the top: what is there moves down, if all of it still fits; else false. */
    private boolean roomAtTop(int w, int h) {
        if (fits(items, 0, 0, w, h, null)) return true;
        for (Item it : items) if (it.y + it.h + h > look.rows) return false;
        for (Item it : items) it.y += h;
        save();
        rebuildHome();
        return true;
    }

    // ------------------------------------------------------------------ apps

    /** Lists the apps and draws their icons, off the main thread; then shows them. */
    private void loadApps() {
        if (iconSize <= 0) return;   // after the first layout
        final int gen = ++loadGen, size = iconSize;
        final Look l = look;
        final PackageManager pm = getPackageManager();
        worker.execute(() -> {
            List<AppTile.App> found = new ArrayList<>();
            Intent mainIntent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            for (ResolveInfo ri : pm.queryIntentActivities(mainIntent, 0)) {
                if (gen != loadGen) return;
                if (getPackageName().equals(ri.activityInfo.packageName)) continue;
                AppTile.App a = new AppTile.App(new ComponentName(ri.activityInfo.packageName, ri.activityInfo.name),
                        String.valueOf(ri.loadLabel(pm)));
                try {
                    a.icon = Icons.draw(ri.loadIcon(pm), l, size);
                } catch (RuntimeException e) {
                    a.icon = null;
                }
                found.add(a);
            }
            Collator col = Collator.getInstance();
            Collections.sort(found, (x, y) -> col.compare(x.label, y.label));
            main.post(() -> {
                if (gen != loadGen) return;
                apps = found;
                byKey.clear();
                for (AppTile.App a : found) byKey.put(a.cn.flattenToString(), a);
                filter();
                loadCats();
                rebuildHome();
            });
        });
    }

    /** Which apps are in each category (off the main thread: guessing asks about each app). */
    private void loadCats() {
        final List<AppTile.App> list = apps;
        final int rev = Cats.rev(this);
        catsRev = rev;
        final PackageManager pm = getPackageManager();
        worker.execute(() -> {
            List<String[]> keys = new ArrayList<>();
            for (AppTile.App a : list) keys.add(new String[]{a.cn.flattenToString(), a.cn.getPackageName()});
            Map<String, List<String>> members = Cats.members(this, keys, pm);
            Map<String, List<AppTile.App>> out = new HashMap<>();
            for (Map.Entry<String, List<String>> en : members.entrySet()) {
                List<AppTile.App> l = new ArrayList<>();
                for (String k : en.getValue()) {
                    for (AppTile.App a : list) if (a.cn.flattenToString().equals(k)) l.add(a);
                }
                out.put(en.getKey(), l);
            }
            main.post(() -> {
                if (list != apps) return;
                catApps = out;
                refreshNotes();
            });
        });
    }

    // ------------------------------------------------------------------ the ring

    @Override
    public float openFan(Cats.Cat cat, float rawX, float rawY, boolean held) {
        if (pressItem != null || progress > 0) return 0;
        List<AppTile.App> in = catApps.get(cat.id);
        if (in == null) in = new ArrayList<>();
        fanTaken = !held;   // a tap: the gesture is over; held: the views under the finger are told to let go
        // the circle centred on the icon: if it doesn't fit on the screen there, the ring draws in (the icon
        // with it) as little as needed
        float reach = fan.reach(in.size());
        float[] ring0 = ring.centreOnScreen();
        int[] at = new int[2];
        root.getLocationOnScreen(at);
        float left = at[0], top = at[1] + insetTop, right = at[0] + root.getWidth(), bottom = at[1] + root.getHeight();
        float k = 1;
        boolean middle = Math.hypot(rawX - ring0[0], rawY - ring0[1]) < 1;   // the ring's middle: drawing in moves nothing
        for (float kk = 1f; kk >= 0.3f && !middle; kk -= 0.01f) {
            float x = ring0[0] + (rawX - ring0[0]) * kk, y = ring0[1] + (rawY - ring0[1]) * kk;
            k = kk;
            if (x - reach >= left && x + reach <= right && y - reach >= top && y + reach <= bottom) break;
        }
        fan.open(cat, in, rawX, rawY, ring0[0] + (rawX - ring0[0]) * k, ring0[1] + (rawY - ring0[1]) * k,
                ring0[0], ring0[1] - ring0[2] - ring.glyphSize(), ring.glyphSize(), look, held);
        fan.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY);
        return k;
    }

    /** The beads on the ring: for each category, how many of its apps have notifications waiting. */
    private void refreshNotes() {
        Set<String> waiting = HomeNotices.waiting();
        Map<String, Integer> counts = new HashMap<>();
        if (!waiting.isEmpty()) {
            for (Map.Entry<String, List<AppTile.App>> en : catApps.entrySet()) {
                Set<String> pkgs = new HashSet<>();
                for (AppTile.App a : en.getValue()) if (waiting.contains(a.cn.getPackageName())) pkgs.add(a.cn.getPackageName());
                if (!pkgs.isEmpty()) counts.put(en.getKey(), pkgs.size());
            }
        }
        ring.notes(counts);
    }

    /** What the middle does (Middle), and its app's icon, on the ring. */
    private void bindMiddle() {
        String tap = Middle.action(this, false), hold = Middle.action(this, true);
        android.graphics.Bitmap icon = null;
        if (Middle.APP.equals(tap)) {
            ComponentName cn = Middle.app(this, false);
            AppTile.App a = cn == null ? null : byKey.get(cn.flattenToString());
            if (a != null) icon = a.icon;
        }
        ring.middle(tap, hold, icon);
    }

    @Override
    public void middle(String action, boolean held) {
        switch (action) {
            case Middle.DRAWER:
                animateTo(1);
                return;
            case Middle.SEARCH:
                animateTo(1);
                search.requestFocus();
                InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                if (imm != null) imm.showSoftInput(search, InputMethodManager.SHOW_IMPLICIT);
                return;
            case Middle.SHADE:
                expandNotifications();
                return;
            case Middle.APP: {
                ComponentName cn = Middle.app(this, held);
                AppTile.App a = cn == null ? null : byKey.get(cn.flattenToString());
                if (a != null) {
                    int[] loc = new int[2];
                    ring.getLocationOnScreen(loc);
                    int sz = Math.round(ring.centreSize()), x = loc[0] + ring.getWidth() / 2 - sz / 2, y = loc[1] + ring.getHeight() / 2 - sz / 2;
                    start(a, ring, new Rect(x, y, x + sz, y + sz));
                } else {   // none chosen, or it was uninstalled
                    Intent i = new Intent(this, HomeSettings.class);
                    startActivity(i);
                }
                return;
            }
            case Middle.RECENTS:
                openCentre();
                return;
            default:
        }
    }

    private void openCentre() {
        if (HomeAccess.recents()) return;
        // the first time: Android lets only an accessibility service open the recent apps; turn Home's on
        Toast.makeText(this, "Turn on \u201cHome: recent apps\u201d", Toast.LENGTH_LONG).show();
        try {
            startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    @Override
    public void launch(AppTile.App app, View from, int x, int y, int size) {
        start(app, from, new Rect(x, y, x + size, y + size));
    }

    @Override
    public void moved(float out) {
        ring.fold(out);
    }

    @Override
    public void closing() {
        ring.unfocus();
    }

    @Override
    public void closed() {
        fanTaken = false;
        ring.unfocus();
        ring.unfold();
    }

    /** The drawer's (or a home app's) menu: which ring categories the app is in. */
    private void chooseCats(ComponentName cn) {
        Set<String> now = Cats.of(this, cn.flattenToString(), cn.getPackageName(), getPackageManager());
        String[] names = new String[Cats.ALL.length];
        boolean[] on = new boolean[Cats.ALL.length];
        for (int i = 0; i < Cats.ALL.length; i++) {
            names[i] = Cats.ALL[i].name;
            on[i] = now.contains(Cats.ALL[i].id);
        }
        dialog().setTitle("Ring categories")
                .setMultiChoiceItems(names, on, (d, which, checked) -> on[which] = checked)
                .setPositiveButton("Done", (d, w) -> {
                    Set<String> chosen = new LinkedHashSet<>();
                    for (int i = 0; i < on.length; i++) if (on[i]) chosen.add(Cats.ALL[i].id);
                    Cats.set(this, cn.flattenToString(), chosen);
                    loadCats();
                })
                .setNegativeButton("Cancel", null).show();
    }

    private void filter() {
        String q = search.getText().toString().trim().toLowerCase(Locale.ROOT);
        shown.clear();
        for (AppTile.App a : apps) if (q.isEmpty() || a.label.toLowerCase(Locale.ROOT).contains(q)) shown.add(a);
        if (!look.sort.equals("name")) {   // most (or least) used first, as Home counted them; A to Z among equals
            Map<String, Double> score = Usage.scores(this);
            int dir = look.sort.equals("least") ? 1 : -1;
            Collections.sort(shown, (x, y) -> dir * Double.compare(score.getOrDefault(x.cn.flattenToString(), 0d),
                    score.getOrDefault(y.cn.flattenToString(), 0d)));
        }
        adapter.notifyDataSetChanged();
    }

    private void launch(AppTile.App a, View v) {
        start(a, v, v == null ? null : new Rect(0, 0, v.getWidth(), v.getHeight()));
    }

    /** Opens an app, growing out of `r` (in `v`'s coordinates). */
    private void start(AppTile.App a, View v, Rect r) {
        Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(a.cn)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        Usage.opened(this, a.cn.flattenToString());
        Bundle opts = null;
        if (v != null && r != null && r.width() > 0) {
            int[] loc = new int[2];
            v.getLocationOnScreen(loc);
            i.setSourceBounds(new Rect(loc[0] + r.left, loc[1] + r.top, loc[0] + r.right, loc[1] + r.bottom));
            opts = ActivityOptions.makeScaleUpAnimation(v, r.left, r.top, r.width(), r.height()).toBundle();
        }
        try {
            startActivity(i, opts);
        } catch (RuntimeException e) {
            Toast.makeText(this, "Can't open " + a.label, Toast.LENGTH_SHORT).show();
        }
    }

    /** Whether the owner can uninstall it: not part of the phone's system, and not Home itself. */
    private boolean removable(String pkg) {
        if (pkg.equals(getPackageName())) return false;
        try {
            android.content.pm.ApplicationInfo ai = getPackageManager().getApplicationInfo(pkg, 0);
            return (ai.flags & (android.content.pm.ApplicationInfo.FLAG_SYSTEM
                    | android.content.pm.ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) == 0;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private void appInfo(ComponentName cn) {
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + cn.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private void removePackage(String pkg) {
        boolean changed = false;
        for (Item it : new ArrayList<>(items)) {
            if (it.cn != null && it.cn.getPackageName().equals(pkg)) {
                items.remove(it);
                changed = true;
            }
        }
        if (changed) {
            save();
            rebuildHome();
        }
    }

    private void checkUpdate() {
        worker.execute(() -> {
            long v = Genie.offered(this);
            main.post(() -> {
                updateRow.setVisibility(v > 0 ? View.VISIBLE : View.GONE);
                updateX.setOnClickListener(x -> {
                    Genie.dismiss(this, v);
                    updateRow.setVisibility(View.GONE);
                });
            });
        });
    }

    @SuppressWarnings("deprecation")
    private void expandNotifications() {
        try {
            Object sb = getSystemService("statusbar");
            Class.forName("android.app.StatusBarManager").getMethod("expandNotificationsPanel").invoke(sb);
        } catch (Exception | LinkageError ignored) {
        }
    }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(search.getWindowToken(), 0);
        search.clearFocus();
    }

    /** The drawer's list. */
    private final class Adapter extends BaseAdapter {
        @Override
        public int getCount() {
            return shown.size();
        }

        @Override
        public Object getItem(int i) {
            return shown.get(i);
        }

        @Override
        public long getItemId(int i) {
            return i;
        }

        @Override
        public View getView(int i, View old, ViewGroup parent) {
            AppTile t = old instanceof AppTile ? (AppTile) old : new AppTile(Home.this);
            AppTile.App a = shown.get(i);
            t.bind(a, iconSize, true, look.text, 0, 0);
            t.setOnClickListener(v -> launch(a, v));
            t.setOnLongClickListener(v -> {
                Item it = new Item();
                it.cn = a.cn;
                press(it, v, true);
                return true;
            });
            return t;
        }
    }

    // ------------------------------------------------------------------ the home page

    private SharedPreferences prefs() {
        return getSharedPreferences("home", MODE_PRIVATE);
    }

    private void loadItems() {
        items = readItems(this);
    }

    /** The home page's items as saved (Settings' preview reads them too). */
    static List<Item> readItems(Context c) {
        List<Item> items = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(c.getSharedPreferences("home", MODE_PRIVATE).getString("items", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                Item it = new Item();
                it.x = o.getInt("x");
                it.y = o.getInt("y");
                it.w = o.optInt("w", 1);
                it.h = o.optInt("h", 1);
                it.widget = o.optInt("widget", -1);
                it.ring = o.optBoolean("ring", false);
                if (!it.big()) {
                    it.cn = ComponentName.unflattenFromString(o.optString("app"));
                    if (it.cn == null) continue;
                }
                items.add(it);
            }
        } catch (JSONException ignored) {
        }
        return items;
    }

    private void save() {
        JSONArray arr = new JSONArray();
        try {
            for (Item it : items) {
                JSONObject o = new JSONObject().put("x", it.x).put("y", it.y).put("w", it.w).put("h", it.h);
                if (it.ring) o.put("ring", true);
                else if (it.isWidget()) o.put("widget", it.widget);
                else o.put("app", it.cn.flattenToString());
                arr.put(o);
            }
        } catch (JSONException ignored) {
        }
        prefs().edit().putString("items", arr.toString()).apply();
    }

    /** Makes the page's views again from the items (after loading, or a change of look). */
    private void rebuildHome() {
        ring.bind(Cats.ring(this), look);
        bindMiddle();
        pad();
        grid.removeAllViews();
        boolean dropped = false;
        for (Item it : new ArrayList<>(items)) {
            it.view = null;
            if (it.isWidget()) {
                AppWidgetProviderInfo info = awm.getAppWidgetInfo(it.widget);
                if (info == null) {   // its app is gone
                    host.deleteAppWidgetId(it.widget);
                    items.remove(it);
                    dropped = true;
                    continue;
                }
                it.view = widgetView(it, info);
            } else {
                AppTile.App a = byKey.get(it.cn.flattenToString());
                if (a == null) continue;   // not listed (yet): keeps its place
                it.view = tile(it, a);
            }
            grid.addView(it.view, new HomeGrid.Cell(it.x, it.y, it.w, it.h));
        }
        if (dropped) save();
    }

    private View tile(Item it, AppTile.App a) {
        AppTile t = new AppTile(this);
        t.bind(a, iconSize, look.labels, look.homeText(), look.labelShadow, look.homeShadow());
        t.setOnClickListener(v -> launch(a, v));
        t.setOnLongClickListener(v -> {
            press(it, v, false);
            return true;
        });
        return t;
    }

    private View widgetView(Item it, AppWidgetProviderInfo info) {
        View v = widgetViews.get(it.widget);
        if (v == null) {
            v = host.createView(this, it.widget, info);
            widgetViews.put(it.widget, v);
        }
        v.setOnLongClickListener(x -> {
            press(it, x, false);
            return true;
        });
        return v;
    }

    private void addItem(Item it) {
        items.add(it);
        save();
        rebuildHome();
    }

    private void removeItem(Item it) {
        items.remove(it);
        if (it.isWidget()) {
            host.deleteAppWidgetId(it.widget);
            widgetViews.remove(it.widget);
        }
        save();
        rebuildHome();
    }

    private static boolean overlaps(Item a, int x, int y, int w, int h) {
        return x < a.x + a.w && a.x < x + w && y < a.y + a.h && a.y < y + h;
    }

    /** Whether w x h cells at x,y are on the page and free (apart from `ignore`). */
    private boolean fits(List<Item> on, int x, int y, int w, int h, Item ignore) {
        if (x < 0 || y < 0 || x + w > look.cols || y + h > look.rows) return false;
        for (Item o : on) if (o != ignore && overlaps(o, x, y, w, h)) return false;
        return true;
    }

    /** A free place for w x h cells, at x,y if free there, else the first one; null if there is none. */
    private int[] spot(List<Item> on, int w, int h, int x, int y) {
        if (x >= 0 && y >= 0) {
            x = Math.min(x, look.cols - w);
            y = Math.min(y, look.rows - h);
            if (fits(on, x, y, w, h, null)) return new int[]{x, y};
        }
        for (int yy = 0; yy + h <= look.rows; yy++)
            for (int xx = 0; xx + w <= look.cols; xx++)
                if (fits(on, xx, yy, w, h, null)) return new int[]{xx, yy};
        return null;
    }

    /** After the grid's size changed: everything that no longer fits moves to a free place (or goes, if none). */
    private void reflow() {
        List<Item> sorted = new ArrayList<>(items);
        Collections.sort(sorted, (a, b) -> a.y != b.y ? Integer.compare(a.y, b.y) : Integer.compare(a.x, b.x));
        List<Item> placed = new ArrayList<>();
        for (Item it : sorted) {
            it.w = Math.min(it.w, look.cols);
            it.h = Math.min(it.h, look.rows);
            if (!fits(placed, it.x, it.y, it.w, it.h, null)) {
                int[] s = spot(placed, it.w, it.h, -1, -1);
                if (s == null) {
                    if (it.isWidget()) host.deleteAppWidgetId(it.widget);
                    continue;
                }
                it.x = s[0];
                it.y = s[1];
            }
            placed.add(it);
        }
        items = placed;
        save();
    }

    /** The cell under a point on the screen. */
    private int[] cellAt(float rawX, float rawY) {
        int[] g = new int[2];
        grid.getLocationOnScreen(g);
        int x = (int) Math.floor((rawX - g[0] - grid.getPaddingLeft()) / grid.cellW());
        int y = (int) Math.floor((rawY - g[1] - grid.getPaddingTop()) / grid.cellH());
        return new int[]{Math.max(0, Math.min(look.cols - 1, x)), Math.max(0, Math.min(look.rows - 1, y))};
    }

    // ------------------------------------------------------------------ menus

    private Context menuContext() {
        return new ContextThemeWrapper(this, look.dark ? android.R.style.Theme_DeviceDefault
                : android.R.style.Theme_DeviceDefault_Light);
    }

    private AlertDialog.Builder dialog() {
        return new AlertDialog.Builder(this, look.dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert
                : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert);
    }

    /** A long press on an app or widget: its menu now; moving the finger turns it into a drag. */
    private void press(Item it, View v, boolean fromDrawer) {
        if (pressItem != null) return;
        pressItem = it;
        pressView = v;
        pressFromDrawer = fromDrawer;
        pressX = lastX;
        pressY = lastY;
        dragging = false;
        cancelSent = false;
        PopupMenu m = new PopupMenu(menuContext(), v);
        Menu menu = m.getMenu();
        if (it.big()) {
            if (it.ring) menu.add(0, 6, 0, "Categories");
            menu.add(0, 4, 1, "Resize");
            menu.add(0, 5, 2, "Remove");
        } else {
            if (fromDrawer) menu.add(0, 1, 0, "Add to home");
            menu.add(0, 7, 1, "Ring categories");
            menu.add(0, 2, 2, "App info");
            if (!fromDrawer) menu.add(0, 3, 3, "Remove");
            if (removable(it.cn.getPackageName())) menu.add(0, 8, 4, "Uninstall");
        }
        m.setOnMenuItemClickListener(mi -> {
            switch (mi.getItemId()) {
                case 1: {
                    int[] s = spot(items, 1, 1, -1, -1);
                    if (s == null) {
                        Toast.makeText(this, "No room on the home page", Toast.LENGTH_SHORT).show();
                    } else {
                        it.x = s[0];
                        it.y = s[1];
                        addItem(it);
                        animateTo(0);
                    }
                    break;
                }
                case 2:
                    appInfo(it.cn);
                    break;
                case 3:
                case 5:
                    removeItem(it);
                    break;
                case 4:
                    resize(it);
                    break;
                case 6:
                    startActivity(new Intent(this, HomeSettings.class).putExtra("ring", true));
                    break;
                case 7:
                    chooseCats(it.cn);
                    break;
                case 8:   // Android asks to confirm; when it's gone the package broadcast takes it off everywhere
                    startActivity(new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + it.cn.getPackageName()))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    break;
                default:
            }
            return true;
        });
        popup = m;
        m.show();
    }

    /**
     * Resizing on the page itself: a fine frame round the widget with a handle on each side; drag a
     * handle and the side follows, a cell at a time, as far as there is room. A tap elsewhere ends it.
     */
    private void resize(Item it) {
        if (it.view == null) return;
        endResize();
        resizing = new ResizeFrame(this, it);
        root.addView(resizing, new FrameLayout.LayoutParams(-1, -1));
    }

    /** Resizing ends: saved, the frame gone. */
    private void endResize() {
        if (resizing == null) return;
        save();
        root.removeView(resizing);
        resizing = null;
    }

    private ResizeFrame resizing;

    private final class ResizeFrame extends View {
        private final Item it;
        private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF r = new RectF();
        private int edge = -1;   // 0 left, 1 top, 2 right, 3 bottom

        ResizeFrame(Context c, Item it) {
            super(c);
            this.it = it;
            line.setStyle(Paint.Style.STROKE);
            line.setStrokeWidth(1.5f * density);
            line.setColor(look.ringLine());
            Look.lineShadow(line, 0.6f, look.ringShadowOf(), density);
            fill.setColor(look.ringLine());
        }

        private void frame() {
            float cw = grid.cellW(), ch = grid.cellH(), m = 3 * density;
            float l = grid.getLeft() + grid.getPaddingLeft(), t = grid.getTop() + grid.getPaddingTop();
            r.set(l + cw * it.x + m, t + ch * it.y + m, l + cw * (it.x + it.w) - m, t + ch * (it.y + it.h) - m);
        }

        private float[] handle(int e) {
            switch (e) {
                case 0: return new float[]{r.left, r.centerY()};
                case 1: return new float[]{r.centerX(), r.top};
                case 2: return new float[]{r.right, r.centerY()};
                default: return new float[]{r.centerX(), r.bottom};
            }
        }

        @Override
        protected void onDraw(Canvas c) {
            frame();
            c.drawRoundRect(r, 10 * density, 10 * density, line);
            for (int e = 0; e < 4; e++) {
                float[] h = handle(e);
                c.drawCircle(h[0], h[1], (e == edge ? 9 : 7) * density, fill);
            }
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            frame();
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    edge = -1;
                    float best = 32 * density;
                    for (int k = 0; k < 4; k++) {
                        float[] h = handle(k);
                        float d = (float) Math.hypot(e.getX() - h[0], e.getY() - h[1]);
                        if (d < best) {
                            best = d;
                            edge = k;
                        }
                    }
                    if (edge < 0 && !r.contains(e.getX(), e.getY())) {   // a tap elsewhere: done
                        endResize();
                        return true;
                    }
                    invalidate();
                    return true;
                case MotionEvent.ACTION_MOVE:
                    if (edge >= 0) drag(e.getX(), e.getY());
                    return true;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    edge = -1;
                    invalidate();
                    return true;
                default:
                    return true;
            }
        }

        private void drag(float x, float y) {
            float cw = grid.cellW(), ch = grid.cellH();
            int cx = Math.round((x - grid.getLeft() - grid.getPaddingLeft()) / cw);
            int cy = Math.round((y - grid.getTop() - grid.getPaddingTop()) / ch);
            int nx = it.x, ny = it.y, nw = it.w, nh = it.h;
            if (edge == 0) { nx = Math.min(cx, it.x + it.w - 1); nw = it.x + it.w - nx; }
            if (edge == 2) nw = Math.max(1, cx - it.x);
            if (edge == 1) { ny = Math.min(cy, it.y + it.h - 1); nh = it.y + it.h - ny; }
            if (edge == 3) nh = Math.max(1, cy - it.y);
            if (nx == it.x && ny == it.y && nw == it.w && nh == it.h) return;
            if (!fits(items, nx, ny, nw, nh, it)) return;
            it.x = nx;
            it.y = ny;
            it.w = nw;
            it.h = nh;
            HomeGrid.Cell p = (HomeGrid.Cell) it.view.getLayoutParams();
            p.x = nx;
            p.y = ny;
            p.w = nw;
            p.h = nh;
            it.view.requestLayout();
            performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
            invalidate();
        }
    }


    // ------------------------------------------------------------------ widgets

    private void widgetPicker(int x, int y) {
        PackageManager pm = getPackageManager();
        List<AppWidgetProviderInfo> all = new ArrayList<>();
        for (AppWidgetProviderInfo p : awm.getInstalledProviders())
            if ((p.widgetCategory & AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN) != 0) all.add(p);
        if (all.isEmpty()) {
            Toast.makeText(this, "No widgets installed", Toast.LENGTH_SHORT).show();
            return;
        }
        new WidgetPicker(this, look, all, this::spanFor, info -> pickWidget(info, x, y)).show();
    }

    /** How many cells a widget takes at first: what it asks for (Android 12+), else its minimum size. */
    private int[] spanFor(AppWidgetProviderInfo p) {
        float cw = Math.max(1, grid.cellW()), ch = Math.max(1, grid.cellH());
        int w = (int) Math.ceil(p.minWidth / cw), h = (int) Math.ceil(p.minHeight / ch);
        if (Build.VERSION.SDK_INT >= 31 && p.targetCellWidth > 0 && p.targetCellHeight > 0) {
            w = p.targetCellWidth;
            h = p.targetCellHeight;
        }
        return new int[]{Math.max(1, Math.min(w, look.cols)), Math.max(1, Math.min(h, look.rows))};
    }

    @SuppressWarnings("deprecation")
    private void pickWidget(AppWidgetProviderInfo info, int x, int y) {
        int id = host.allocateAppWidgetId();
        pendingWidget = id;
        pendingInfo = info;
        pendingX = x;
        pendingY = y;
        if (awm.bindAppWidgetIdIfAllowed(id, info.getProfile(), info.provider, null)) {
            configureWidget();
        } else {   // Android asks the owner once whether this app may add widgets
            Intent i = new Intent(AppWidgetManager.ACTION_APPWIDGET_BIND)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_PROVIDER, info.provider)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_PROVIDER_PROFILE, info.getProfile());
            try {
                startActivityForResult(i, REQ_BIND);
            } catch (ActivityNotFoundException e) {
                dropPending();
            }
        }
    }

    private void configureWidget() {
        boolean optional = (pendingInfo.widgetFeatures & AppWidgetProviderInfo.WIDGET_FEATURE_CONFIGURATION_OPTIONAL) != 0;
        if (pendingInfo.configure != null && !optional) {
            try {
                host.startAppWidgetConfigureActivityForResult(this, pendingWidget, 0, REQ_CONFIG, null);
                return;
            } catch (ActivityNotFoundException | SecurityException e) {
                // place it without its setup
            }
        }
        placeWidget();
    }

    private void placeWidget() {
        int[] span = spanFor(pendingInfo);
        int[] s = null;
        if (pendingTop) {   // the clock Home starts with: the whole width, at the top
            int h = Math.min(span[1], 2);
            if (roomAtTop(look.cols, h)) {
                span = new int[]{look.cols, h};
                s = new int[]{0, 0};
            }
            pendingTop = false;
        }
        if (s == null) s = spot(items, span[0], span[1], pendingX, pendingY);
        if (s == null && (span[0] > 1 || span[1] > 1)) {
            span = new int[]{1, 1};
            s = spot(items, 1, 1, pendingX, pendingY);
        }
        if (s == null) {
            Toast.makeText(this, "No room on the home page", Toast.LENGTH_SHORT).show();
            dropPending();
            return;
        }
        Item it = new Item();
        it.widget = pendingWidget;
        it.x = s[0];
        it.y = s[1];
        it.w = span[0];
        it.h = span[1];
        pendingWidget = -1;
        pendingInfo = null;
        addItem(it);
        if (progress > 0) animateTo(0);   // show where it went
    }

    private void dropPending() {
        pendingTop = false;
        if (pendingWidget >= 0) host.deleteAppWidgetId(pendingWidget);
        pendingWidget = -1;
        pendingInfo = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (pendingWidget < 0 || pendingInfo == null) return;
        if (result != RESULT_OK) {
            dropPending();
        } else if (req == REQ_BIND) {
            configureWidget();
        } else if (req == REQ_CONFIG) {
            placeWidget();
        }
    }

    // ------------------------------------------------------------------ long press and drag

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        lastX = e.getRawX();
        lastY = e.getRawY();
        if (resizing != null) {   // while resizing every touch is the frame's: no all apps, no shade
            MotionEvent m = MotionEvent.obtain(e);
            int[] at = new int[2];
            resizing.getLocationOnScreen(at);
            m.setLocation(e.getRawX() - at[0], e.getRawY() - at[1]);
            resizing.onTouchEvent(m);
            m.recycle();
            return true;
        }
        if (fan.isOpen()) {
            if (!fanTaken) {   // the views under the finger let go
                fanTaken = true;
                MotionEvent c = MotionEvent.obtain(e);
                c.setAction(MotionEvent.ACTION_CANCEL);
                super.dispatchTouchEvent(c);
                c.recycle();
            }
            fan.touch(e);
            return true;
        }
        if (pressItem == null) return super.dispatchTouchEvent(e);
        if (!cancelSent) {   // from now on the gesture is ours: the views under it let go
            cancelSent = true;
            MotionEvent c = MotionEvent.obtain(e);
            c.setAction(MotionEvent.ACTION_CANCEL);
            super.dispatchTouchEvent(c);
            c.recycle();
        }
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_MOVE:
                if (!dragging && Math.hypot(lastX - pressX, lastY - pressY) > slop * 1.5) startDrag();
                if (dragging) moveDrag();
                break;
            case MotionEvent.ACTION_UP:
                endPress(dragging);
                break;
            case MotionEvent.ACTION_CANCEL:
                endPress(false);
                break;
            default:
        }
        return true;
    }

    private void startDrag() {
        if (pressView == null || pressView.getWidth() == 0) {
            endPress(false);
            return;
        }
        dragging = true;
        if (popup != null) popup.dismiss();
        View src = pressView;
        int[] loc = new int[2];
        src.getLocationOnScreen(loc);
        root.getLocationOnScreen(rootLoc);
        Bitmap snap = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
        src.draw(new Canvas(snap));
        floater = new ImageView(this);
        floater.setImageBitmap(snap);
        root.addView(floater, new FrameLayout.LayoutParams(src.getWidth(), src.getHeight()));
        offX = pressX - loc[0];
        offY = pressY - loc[1];
        floater.setAlpha(0.9f);
        floater.setScaleX(1.06f);
        floater.setScaleY(1.06f);
        if (pressFromDrawer) animateTo(0);
        else src.setVisibility(View.INVISIBLE);
        moveDrag();
    }

    private void moveDrag() {
        if (floater == null) return;
        floater.setX(lastX - offX - rootLoc[0]);
        floater.setY(lastY - offY - rootLoc[1]);
        Item it = pressItem;
        // an app over one of the ring's categories: dropped there it joins that category
        targetCat = it.big() ? -1 : ring.catAtScreen(lastX, lastY);
        ring.hover(targetCat);
        if (targetCat >= 0) {
            targetOk = false;
            grid.clearHighlight();
            return;
        }
        int w = it.big() ? it.w : 1, h = it.big() ? it.h : 1;
        int x, y;
        if (it.big()) {   // where its top-left corner is
            int[] g = new int[2];
            grid.getLocationOnScreen(g);
            x = Math.round((lastX - offX - g[0] - grid.getPaddingLeft()) / grid.cellW());
            y = Math.round((lastY - offY - g[1] - grid.getPaddingTop()) / grid.cellH());
        } else {   // the cell under the finger
            int[] c = cellAt(lastX, lastY);
            x = c[0];
            y = c[1];
        }
        x = Math.max(0, Math.min(look.cols - w, x));
        y = Math.max(0, Math.min(look.rows - h, y));
        targetX = x;
        targetY = y;
        targetOk = fits(items, x, y, w, h, pressFromDrawer ? null : it);
        grid.highlight(x, y, w, h, targetOk);
    }

    /** The finger is lifted (drop: put the dragged item where it was shown to go). */
    private void endPress(boolean drop) {
        Item it = pressItem;
        if (it == null) return;
        grid.clearHighlight();
        ring.hover(-1);
        if (floater != null) {
            root.removeView(floater);
            floater = null;
        }
        if (dragging && drop && targetCat >= 0 && it.cn != null) {
            List<Cats.Cat> onRing = Cats.ring(this);
            if (targetCat < onRing.size()) {
                Set<String> now = new LinkedHashSet<>(Cats.of(this, it.cn.flattenToString(), it.cn.getPackageName(), getPackageManager()));
                now.add(onRing.get(targetCat).id);
                Cats.set(this, it.cn.flattenToString(), now);
                loadCats();
                ring.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY);
            }
        }
        targetCat = -1;
        if (dragging && drop && targetOk) {
            it.x = targetX;
            it.y = targetY;
            if (pressFromDrawer) {
                addItem(it);
            } else {
                save();
                if (it.view != null) {
                    HomeGrid.Cell p = (HomeGrid.Cell) it.view.getLayoutParams();
                    p.x = it.x;
                    p.y = it.y;
                    it.view.requestLayout();
                }
            }
        }
        if (!pressFromDrawer && pressView != null) pressView.setVisibility(View.VISIBLE);
        pressItem = null;
        pressView = null;
        dragging = false;
    }

    // ------------------------------------------------------------------ the drawer

    private void setProgress(float p) {
        progress = Math.max(0, Math.min(1, p));
        float h = drawer.getHeight() > 0 ? drawer.getHeight() : getResources().getDisplayMetrics().heightPixels;
        drawer.setTranslationY((1 - progress) * h);
        drawer.setVisibility(progress > 0 ? View.VISIBLE : View.INVISIBLE);
        // the page stays, a little back; the ring (under the card) folds away
        grid.setAlpha(1 - 0.45f * progress);
        grid.setTranslationY(-progress * dp(16));
        ring.setAlpha(1 - progress);
        ring.setScaleX(1 - 0.08f * progress);
        ring.setScaleY(1 - 0.08f * progress);
        bars();
    }

    private void animateTo(float target) {
        anim.set(progress);
        anim.to(target, (long) (120 + 180 * Math.abs(target - progress)), new DecelerateInterpolator(1.6f));
        if (target == 0) hideKeyboard();
    }

    /** The page and the drawer: a swipe up opens the drawer, down (at its top) closes it; down on the page pulls the shade. */
    private final class Root extends FrameLayout {
        private float x0, y0, start;
        private boolean tracking, done;
        private VelocityTracker vt;

        Root(Context c) {
            super(c);
        }

        /** Whether this move starts a gesture of ours. */
        private boolean detect(MotionEvent e) {
            float dx = e.getRawX() - x0, dy = e.getRawY() - y0;
            if (tracking || done || Math.abs(dy) < slop || Math.abs(dy) < Math.abs(dx) * 1.2f) return false;
            if (progress == 0 && dy < 0) {
                start = 0;
            } else if (progress == 0 && dy > 0) {
                done = true;
                expandNotifications();
                return true;
            } else if (progress == 1 && dy > 0 && !list.canScrollVertically(-1)) {
                start = 1;
                hideKeyboard();
            } else {
                return false;
            }
            anim.cancel();
            tracking = true;
            y0 = e.getRawY();
            return true;
        }

        @Override
        public boolean onInterceptTouchEvent(MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    x0 = e.getRawX();
                    y0 = e.getRawY();
                    tracking = false;
                    done = false;
                    if (vt == null) vt = VelocityTracker.obtain();
                    vt.clear();
                    vt.addMovement(e);
                    return false;
                case MotionEvent.ACTION_MOVE:
                    vt.addMovement(e);
                    return detect(e);
                default:
                    return false;
            }
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            if (vt == null) vt = VelocityTracker.obtain();
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    return true;
                case MotionEvent.ACTION_MOVE:
                    vt.addMovement(e);
                    if (!tracking) detect(e);
                    if (tracking) setProgress(start - (e.getRawY() - y0) / Math.max(1f, drawer.getHeight() > 0 ? drawer.getHeight() : getHeight() * 0.8f));
                    return true;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    if (tracking) {
                        vt.addMovement(e);
                        vt.computeCurrentVelocity(1000);
                        float v = vt.getYVelocity(), fast = 600 * density;
                        animateTo(v < -fast ? 1 : v > fast ? 0 : (progress > 0.5f ? 1 : 0));
                    }
                    tracking = false;
                    return true;
                default:
                    return true;
            }
        }
    }

    /** Settings: a gear of thin lines (a ring of teeth round a hole), as the ring's icons are drawn. */
    static final class Gear extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Path path = new android.graphics.Path();

        private final boolean widgets;

        /** widgets: instead a widget's sign, a large tile and two small ones. */
        Gear(Context c, boolean widgets) {
            super(c);
            this.widgets = widgets;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeJoin(Paint.Join.ROUND);
            float d = c.getResources().getDisplayMetrics().density;
            p.setStrokeWidth(1.5f * d);
            setClickable(true);
        }

        void setColor(int color) {
            p.setColor(color);
            invalidate();
        }

        @Override
        protected void onDraw(Canvas c) {
            float cx = getWidth() / 2f, cy = getHeight() / 2f, u = Math.min(getWidth(), getHeight()) / 48f;
            if (widgets) {
                float r = 1.6f * u, g = 2.2f * u, e = 10f * u;   // half-size, rounding, gap
                c.drawRoundRect(cx - e, cy - e, cx - g / 2, cy + e, r, r, p);
                c.drawRoundRect(cx + g / 2, cy - e, cx + e, cy - g / 2, r, r, p);
                c.drawRoundRect(cx + g / 2, cy + g / 2, cx + e, cy + e, r, r, p);
                return;
            }
            float outer = 10.5f * u, inner = 8f * u;
            path.reset();
            int teeth = 8;
            for (int k = 0; k < teeth; k++) {   // each tooth: up, across the top, down, across the root
                double a = k * 2 * Math.PI / teeth, w = Math.PI / teeth * 0.45, r = Math.PI / teeth;
                double[][] pts = {{a - r, inner}, {a - w, inner}, {a - w * 0.8, outer}, {a + w * 0.8, outer}, {a + w, inner}};
                for (int j = 0; j < pts.length; j++) {
                    float x = cx + (float) (Math.cos(pts[j][0]) * pts[j][1]), y = cy + (float) (Math.sin(pts[j][0]) * pts[j][1]);
                    if (k == 0 && j == 0) path.moveTo(x, y);
                    else path.lineTo(x, y);
                }
            }
            path.close();
            c.drawPath(path, p);
            c.drawCircle(cx, cy, 3.4f * u, p);
        }
    }
}
