package com.omgworks.calendar;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** A real collection: the launcher scrolls all tasks without opening the app. */
public final class TaskWidgetService extends RemoteViewsService {
    @Override public RemoteViewsFactory onGetViewFactory(Intent intent) { return new Factory(this,intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID,-1)); }
    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final int widget;
        private List<JSONObject> items = new ArrayList<>();
        private ZonedDateTime now;
        private String epoch;
        Factory(Context context) { this(context,-1); }
        Factory(Context context,int widget) { this.context = context;this.widget=widget; }
        @Override public void onCreate() { onDataSetChanged(); }
        @Override public void onDataSetChanged() {
            now = ZonedDateTime.now(ZoneId.of(CalendarRefresh.preferences(context).getString("zone", "Asia/Seoul")));
            epoch = WidgetTasks.epoch(context);
            items = CalendarRefresh.preferences(context).contains("token")
                    ? CalendarWidgets.taskCollection(CalendarRefresh.preferences(context), now, widget) : new ArrayList<>();
        }
        @Override public void onDestroy() { items.clear(); }
        @Override public int getCount() { return items.size(); }
        @Override public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) return null;
            JSONObject item = items.get(position);
            return item.has("widget_row_kind") ? CalendarWidgets.taskSectionRow(context, item, epoch)
                    : CalendarWidgets.taskRow(context, item, now, epoch);
        }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 3; }
        @Override public long getItemId(int position) {
            // FNV-1a keeps IDs stable across removals, refreshes and duplicate titles.
            long hash = 0xcbf29ce484222325L;
            for (char c : items.get(position).optString("id").toCharArray()) { hash ^= c; hash *= 0x100000001b3L; }
            return hash;
        }
        @Override public boolean hasStableIds() { return true; }
    }
}
