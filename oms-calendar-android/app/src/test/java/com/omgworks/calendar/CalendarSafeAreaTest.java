package com.omgworks.calendar;

import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.WindowInsetsCompat;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class CalendarSafeAreaTest {
    private WindowInsetsCompat insets(Insets bars, Insets cutout, Insets keyboard) {
        return new WindowInsetsCompat.Builder()
                .setInsets(WindowInsetsCompat.Type.systemBars(), bars)
                .setInsets(WindowInsetsCompat.Type.displayCutout(), cutout)
                .setInsets(WindowInsetsCompat.Type.ime(), keyboard)
                .setVisible(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime(), true).build();
    }
    private void assertViewport(ViewGroup root, WebView web, int width, int height,
            WindowInsetsCompat insets, int left, int top, int right, int bottom) {
        assertEquals("fixture safe top", top, insets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()).top);
        assertTrue(CalendarActivity.applySafeArea(root, insets).isConsumed());
        assertEquals("native top padding", top, root.getPaddingTop());
        root.forceLayout();
        web.forceLayout();
        root.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        root.layout(0, 0, width, height);
        assertEquals("padding after layout", top, root.getPaddingTop());
        assertEquals(left, web.getLeft());
        assertEquals(top, web.getTop());
        assertEquals(width - right, web.getRight());
        assertEquals(height - bottom, web.getBottom());
    }
    @Test public void todoAndCalendarReserveBarsCutoutsAndKeyboardWithoutAccumulatingPadding() {
        for (boolean tasks : new boolean[]{false, true}) {
            ActivityController<CalendarActivity> controller = Robolectric.buildActivity(CalendarActivity.class,
                    new Intent().putExtra("tasks", tasks)).create();
            try {
                CalendarActivity activity = controller.get();
                ViewGroup root = (ViewGroup)((ViewGroup)activity.findViewById(android.R.id.content)).getChildAt(0);
                WebView web = (WebView)root.getChildAt(0);
                // Isolate synthetic screen geometry from Robolectric's empty window-inset pass.
                ((ViewGroup)root.getParent()).removeView(root);
                root.setVisibility(View.VISIBLE);
                web.setVisibility(View.VISIBLE);
                assertTrue(web.getUrl().contains(tasks ? "/mission.html" : "/calendar.html"));
                WindowInsetsCompat portrait = insets(Insets.of(0, 24, 0, 48), Insets.of(0, 36, 0, 0), Insets.NONE);
                assertViewport(root, web, 412, 850, portrait, 0, 36, 0, 48);
                assertViewport(root, web, 412, 850, portrait, 0, 36, 0, 48);
                assertViewport(root, web, 412, 850,
                        insets(Insets.of(0, 24, 0, 48), Insets.of(0, 36, 0, 0), Insets.of(0, 0, 0, 300)),
                        0, 36, 0, 300);
                assertViewport(root, web, 412, 850, portrait, 0, 36, 0, 48);
                assertViewport(root, web, 850, 412,
                        insets(Insets.of(0, 24, 48, 0), Insets.of(36, 0, 0, 0), Insets.NONE),
                        36, 24, 48, 0);
            } finally { controller.destroy(); }
        }
    }
}
