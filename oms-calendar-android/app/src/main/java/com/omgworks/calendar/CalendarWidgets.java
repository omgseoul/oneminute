package com.omgworks.calendar;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Build;
import android.util.SizeF;
import android.content.res.Configuration;
import java.util.LinkedHashMap;
import java.util.Map;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Comparator;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;

public final class CalendarWidgets {
    static final String TASK_ACTION = "com.omgworks.calendar.TASK_WIDGET_ACTION";
    private static final String TOGGLE_FILTER = "com.omgworks.calendar.TOGGLE_WIDGET_FILTER";
    private static final String CHANGE_MONTH = "com.omgworks.calendar.CHANGE_WIDGET_MONTH";
    private static final String[] WEEK = {"일", "월", "화", "수", "목", "금", "토"};
    private CalendarWidgets() {}

    public static class Events extends AppWidgetProvider {
        @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            refresh(context, false);
            CalendarRefresh.schedule(context, true);
        }
        @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
            render(context, manager, id, false);
        }
        @Override public void onReceive(Context context, Intent intent) {
            super.onReceive(context, intent);
            if (TOGGLE_FILTER.equals(intent.getAction())) {
                int widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
                String filter = intent.getStringExtra("filter");
                if (widget < 0 || !("events".equals(filter) || "tasks".equals(filter))) return;
                SharedPreferences prefs = CalendarRefresh.preferences(context);
                String key = filterKey(widget, filter);
                prefs.edit().putBoolean(key, !prefs.getBoolean(key, true)).apply();
                render(context, AppWidgetManager.getInstance(context), widget, false);
                return;
            }
            if (CHANGE_MONTH.equals(intent.getAction())) {
                int widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
                if (widget < 0) return;
                SharedPreferences prefs = CalendarRefresh.preferences(context);
                LocalDate today = LocalDate.now(ZoneId.of(prefs.getString("zone", "Asia/Seoul"))).withDayOfMonth(1);
                LocalDate month;
                try { month = LocalDate.parse(prefs.getString("widget_month_" + widget, today.toString())); }
                catch (Exception ignored) { month = today; }
                month = month.plusMonths(intent.getIntExtra("direction", 0));
                if (month.isBefore(today.minusMonths(11)) || month.isAfter(today.plusMonths(11))) return;
                prefs.edit().putString("widget_month_" + widget, month.toString())
                        .putString("widget_day_" + widget, month.equals(today) ? LocalDate.now(ZoneId.of(prefs.getString("zone", "Asia/Seoul"))).toString() : month.toString()).apply();
                render(context, AppWidgetManager.getInstance(context), widget, false);
                CalendarRefresh.schedule(context, true);
                return;
            }

        }
        @Override public void onDeleted(Context context, int[] ids) {
            SharedPreferences.Editor prefs = CalendarRefresh.preferences(context).edit();
            for (int id : ids) prefs.remove("widget_day_" + id).remove("widget_month_" + id)
                    .remove(filterKey(id, "events")).remove(filterKey(id, "tasks"));
            prefs.apply();
        }
    }

    public static final class Fortnight extends Events {}

    public static final class Tasks extends AppWidgetProvider {
        @Override public void onDeleted(Context context,int[] ids){
            SharedPreferences prefs=CalendarRefresh.preferences(context);SharedPreferences.Editor edit=prefs.edit();
            for(String key:prefs.getAll().keySet())if(key.startsWith("todo_filter_"))for(int id:ids)
                if(key.endsWith("_"+id+"_scope")||key.endsWith("_"+id+"_property")||key.endsWith("_"+id+"_roles"))edit.remove(key);
            edit.apply();
        }

        @Override public void onReceive(Context context, Intent intent) {
            super.onReceive(context, intent);
            if (!TASK_ACTION.equals(intent.getAction())) return;
            String id = intent.getStringExtra("task_id"), epoch = intent.getStringExtra("session_epoch");
            if (!WidgetTasks.current(context, epoch)) return;
            if ("more_completed".equals(intent.getStringExtra("operation"))) {
                int widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
                if (widget >= 0) context.startActivity(completedTaskIntent(context, widget));
                return;
            }
            JSONObject item = WidgetTasks.find(CalendarRefresh.preferences(context), id);
            if (item == null) return;
            if ("complete".equals(intent.getStringExtra("operation")) && !item.optBoolean("photo_required") && !item.optBoolean("widget_completed")) {
                WidgetTasks.enqueue(context, id, epoch);
            } else {
                context.startActivity(CalendarActivity.taskIntent(context, id, false).putExtra("task_scope",TaskWidgetFilters.itemScope(item)).putExtra("task_property",item.optString("property_id")));
                if ("complete".equals(intent.getStringExtra("operation")) && item.optBoolean("photo_required") && !item.optBoolean("widget_completed"))
                    WidgetTasks.toast(context, "완료 사진이 필요한 항목입니다. 상세 화면에서 완료해주세요.");
            }
        }
        @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            refresh(context, true);
            CalendarRefresh.schedule(context, true);
        }
        @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
            render(context, manager, id, true);
        }
    }

    static void refresh(Context context, boolean tasks) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, tasks ? Tasks.class : Events.class));
        for (int id : ids) render(context, manager, id, tasks);
        if (tasks) manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_task_list);
        else for (int id : manager.getAppWidgetIds(new ComponentName(context, Fortnight.class))) render(context, manager, id, false);
    }

    private static RemoteViews layout(Context context, int id) { return new RemoteViews(context.getPackageName(), id); }

    private static List<JSONObject> load(SharedPreferences prefs, String key) {
        try {
            List<JSONObject> unique = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JSONObject item : CalendarRefresh.rows(new JSONArray(prefs.getString(key, "[]")))) {
                String id = item.optString("id", "");
                // Same titles can belong to different tasks. Deduplicate only stable IDs.
                if (id.isEmpty() || seen.add(id)) unique.add(item);
            }
            return unique;
        }
        catch (Exception ignored) { return CalendarRefresh.rows(null); }
    }

    private static void render(Context context, AppWidgetManager manager, int id, boolean tasks) {
        SharedPreferences prefs = CalendarRefresh.preferences(context);
        Bundle options = manager.getAppWidgetOptions(id);
        ZoneId zone = ZoneId.of(prefs.getString("zone", "Asia/Seoul"));
        ZonedDateTime now = ZonedDateTime.now(zone);
        if (Build.VERSION.SDK_INT >= 31) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> layouts = new LinkedHashMap<>();
                for (SizeF size : sizes) {
                    if (size.getWidth() > 0 && size.getHeight() > 0 && layouts.size() < 16)
                        layouts.put(size, buildViews(context, id, tasks, Math.round(size.getHeight()), now));
                }
                if (!layouts.isEmpty()) {
                    manager.updateAppWidget(id, new RemoteViews(layouts));
                    return;
                }
            }
        }
        boolean landscape = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int height = options.getInt(landscape ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT
                : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT,
                options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, tasks ? 72 : 240));
        manager.updateAppWidget(id, buildViews(context, id, tasks, height, now));
    }

    static RemoteViews buildViews(Context context, int id, boolean tasks, int height, ZonedDateTime now) {
        SharedPreferences prefs = CalendarRefresh.preferences(context);
        ZoneId zone = now.getZone();
        LocalDate today = now.toLocalDate(), selected = today;
        try { selected = LocalDate.parse(prefs.getString("widget_day_" + id, today.toString())); }
        catch (Exception ignored) {}
        LocalDate displayMonth = today.withDayOfMonth(1);
        try { displayMonth = LocalDate.parse(prefs.getString("widget_month_" + id, displayMonth.toString())); }
        catch (Exception ignored) {}
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        boolean fortnight = info != null && Fortnight.class.getName().equals(info.provider.getClassName());
        boolean month = !tasks && !fortnight && height >= 225;
        boolean week = !tasks && !month;
        if (!(month || week) || (week && !sunday(selected).equals(sunday(today)))) selected = today;
        if (month && !selected.withDayOfMonth(1).equals(displayMonth)) selected = displayMonth.equals(today.withDayOfMonth(1)) ? today : displayMonth;

        RemoteViews views = layout(context, R.layout.widget_calendar);
        {
            float density = context.getResources().getDisplayMetrics().density;
            views.setViewPadding(R.id.widget_panel, Math.round(6 * density), Math.round(4 * density),
                    Math.round(6 * density), Math.round(4 * density));
        }
        // Launchers reapply RemoteViews to existing layouts during resize and refresh.
        // Always replace dynamic children, including when switching to an empty state.
        views.removeAllViews(R.id.widget_grid);
        views.removeAllViews(R.id.widget_entries);
        views.setViewVisibility(R.id.widget_grid, !tasks && (month || week) && prefs.contains("token") ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_filters, View.GONE);
        views.setViewVisibility(R.id.widget_action, tasks ? View.VISIBLE : View.GONE);
        views.setOnClickPendingIntent(R.id.widget_title, open(context, tasks, false));
        views.setViewVisibility(R.id.widget_previous, month ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_next, month ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_task_list, tasks ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_task_empty, View.GONE);
        views.setViewVisibility(R.id.widget_entries, tasks || prefs.contains("token") ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_count, View.GONE);
        views.setViewVisibility(R.id.widget_header, tasks ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_task_header, tasks ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_title, tasks ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_task_heading, tasks ? View.VISIBLE : View.GONE);
        views.setOnClickPendingIntent(R.id.widget_task_heading, openTask(context, id, false));
        if (month) {
            views.setOnClickPendingIntent(R.id.widget_previous, changeMonth(context, id, -1));
            views.setOnClickPendingIntent(R.id.widget_next, changeMonth(context, id, 1));
        }
        views.setTextViewText(R.id.widget_title, tasks ? "OMS To do"
                : month ? format(displayMonth, "yyyy년 M월")
                : week ? format(sunday(today), "M월 d일") + " – " + format(sunday(today).plusDays(13), "M월 d일")
                : format(today, "M월 d일 EEEE"));

        if (tasks) {
            views.setViewVisibility(R.id.widget_action, View.VISIBLE);
            views.setContentDescription(R.id.widget_action, "새 To do 작성");
            views.setOnClickPendingIntent(R.id.widget_action, openTask(context, id, true));
            bindTaskFilters(context,views,id,prefs);
        }

        if (tasks) {
            List<JSONObject> list = prefs.contains("token") ? filteredTasks(prefs, now, id) : new ArrayList<>();
            views.setTextViewText(R.id.widget_count, String.valueOf(list.size()));
            views.setTextViewText(R.id.widget_task_empty, prefs.contains("token") ? "미완료 할 일이 없습니다." : "앱에서 로그인하면 표시됩니다.");
            views.setOnClickPendingIntent(R.id.widget_task_empty, open(context, true, false));
            Intent adapter = new Intent(context, TaskWidgetService.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id).setData(android.net.Uri.parse("oms-tasks://widget/" + id));
            views.setRemoteAdapter(R.id.widget_task_list, adapter);
            views.setEmptyView(R.id.widget_task_list, R.id.widget_task_empty);
            Intent action = new Intent(context, Tasks.class).setAction(TASK_ACTION).setData(android.net.Uri.parse("oms-tasks://action/" + id)).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            views.setPendingIntentTemplate(R.id.widget_task_list, PendingIntent.getBroadcast(context, id, action,
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)));
        } else if (!prefs.contains("token")) {
            entry(context, views, "", "앱에서 로그인하면 표시됩니다.", "", "");
        } else {
            boolean showEvents = prefs.getBoolean(filterKey(id, "events"), true);
            boolean showTasks = prefs.getBoolean(filterKey(id, "tasks"), true);
            views.setViewVisibility(R.id.widget_filters, View.VISIBLE);
            bindFilter(context, views, id, fortnight, R.id.widget_filter_events, "events", "일정", showEvents);
            bindFilter(context, views, id, fortnight, R.id.widget_filter_tasks, "tasks", "To do", showTasks);
            List<JSONObject> list = showEvents ? load(prefs, "widget_events") : new ArrayList<>();
            List<JSONObject> due = showTasks ? sortedTasks(prefs, now) : new ArrayList<>();
            if ("owner".equals(prefs.getString("role", ""))) due.removeIf(item->!TaskWidgetFilters.privateItem(item));
            grid(context, views, id, list, due, zone, today, selected, month, displayMonth, height);
        }
        return views;
    }

    static List<JSONObject> filteredTasks(SharedPreferences prefs, ZonedDateTime now, int id) {
        List<JSONObject> rows=sortedTasks(prefs,now);rows.removeIf(item->!TaskWidgetFilters.matches(prefs,id,item));return rows;
    }
    static Intent completedTaskIntent(Context context, int id) {
        SharedPreferences prefs = CalendarRefresh.preferences(context);
        return CalendarActivity.taskIntent(context, "", false)
                .setData(android.net.Uri.parse("oms-calendar://todo/completed/" + id))
                .putExtra("task_view", "completed").putExtra("task_scope", TaskWidgetFilters.scope(prefs, id))
                .putExtra("task_property", TaskWidgetFilters.property(prefs, id).isEmpty() ? "all" : TaskWidgetFilters.property(prefs, id))
                .putExtra("task_roles", TaskWidgetFilters.roles(prefs, id));
    }
    private static PendingIntent openTask(Context context,int id,boolean create) {
        SharedPreferences prefs=CalendarRefresh.preferences(context);
        Intent intent=CalendarActivity.taskIntent(context,"",create).putExtra("task_scope",TaskWidgetFilters.scope(prefs,id))
                .putExtra("task_property",TaskWidgetFilters.property(prefs,id)).putExtra("task_roles",TaskWidgetFilters.roles(prefs,id));
        return PendingIntent.getActivity(context,10000+id*2+(create?1:0),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    private static void bindTaskFilters(Context context,RemoteViews views,int id,SharedPreferences prefs) {
        boolean personal="personal".equals(TaskWidgetFilters.scope(prefs,id));
        views.setViewVisibility(R.id.widget_task_scope,"owner".equals(prefs.getString("role",""))?View.VISIBLE:View.GONE);
        views.setTextViewText(R.id.widget_task_scope,(personal?"개인":"사업"));
        views.setTextViewText(R.id.widget_task_property,TaskWidgetFilters.propertyLabel(prefs,id));
        views.setTextViewText(R.id.widget_task_roles,TaskWidgetFilters.roleLabel(prefs,id));
        views.setViewVisibility(R.id.widget_task_property,personal?View.GONE:View.VISIBLE);
        views.setViewVisibility(R.id.widget_task_roles,personal?View.GONE:View.VISIBLE);
        views.setViewVisibility(R.id.widget_task_spacer,personal?View.VISIBLE:View.GONE);
        String[] filters={"scope","property","roles"};int[] fields={R.id.widget_task_scope,R.id.widget_task_property,R.id.widget_task_roles};
        for(int n=0;n<filters.length;n++){
            Intent intent=new Intent(context,TaskWidgetFilterActivity.class).setData(android.net.Uri.parse("oms-task-filter://"+id+"/"+filters[n]))
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id).putExtra("filter",filters[n]).putExtra("epoch",WidgetTasks.epoch(context));
            views.setOnClickPendingIntent(fields[n],PendingIntent.getActivity(context,0,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
        }
        views.setContentDescription(R.id.widget_task_scope,"개인 또는 사업 선택");
        views.setContentDescription(R.id.widget_task_property,"지점 선택: "+TaskWidgetFilters.propertyLabel(prefs,id));
        views.setContentDescription(R.id.widget_task_roles,"관리자·직원 복수 선택: "+TaskWidgetFilters.roleLabel(prefs,id));
    }
    static List<JSONObject> sortedTasks(SharedPreferences prefs, ZonedDateTime now) {
        List<JSONObject> list = load(prefs, "widget_tasks");
        java.util.Set<String> pending = WidgetTasks.pending(prefs);
        list.removeIf(item -> item.optBoolean("widget_completed") || pending.contains(item.optString("id")));
        list.sort(Comparator.<JSONObject>comparingInt(item -> due(item).isBefore(now.toInstant()) ? 0 : 1)
                .thenComparingInt(CalendarRefresh::priority).thenComparing(CalendarWidgets::due));
        return list;
    }

    static List<JSONObject> taskCollection(SharedPreferences prefs, ZonedDateTime now, int widget) {
        List<JSONObject> result = widget < 0 ? sortedTasks(prefs, now) : filteredTasks(prefs, now, widget);
        List<JSONObject> completed = new ArrayList<>();
        java.util.Set<String> pending = WidgetTasks.pending(prefs);
        for (JSONObject item : load(prefs, "widget_tasks")) {
            if (widget >= 0 && !TaskWidgetFilters.matches(prefs, widget, item)) continue;
            if (pending.contains(item.optString("id"))) {
                try { item.put("widget_processing", true); } catch (org.json.JSONException ignored) {}
                result.add(item);
            } else if (item.optBoolean("widget_completed")) completed.add(item);
        }
        completed.sort(Comparator.<JSONObject, Instant>comparing(item -> CalendarRefresh.time(item, "widget_completed_at", Instant.EPOCH)).reversed()
                .thenComparing(item -> CalendarRefresh.time(item, "created_at", Instant.EPOCH), Comparator.reverseOrder())
                .thenComparing(item -> item.optString("id")));
        if (!completed.isEmpty()) {
            result.add(taskSection("completed_header"));
            result.addAll(completed.subList(0, Math.min(3, completed.size())));
            result.add(taskSection("completed_more"));
        }
        return result;
    }
    private static JSONObject taskSection(String kind) {
        JSONObject row = new JSONObject();
        try { row.put("id", "section:" + kind).put("widget_row_kind", kind); } catch (org.json.JSONException ignored) {}
        return row;
    }
    static RemoteViews taskSectionRow(Context context, JSONObject item, String epoch) {
        boolean more = "completed_more".equals(item.optString("widget_row_kind"));
        RemoteViews row = layout(context, more ? R.layout.widget_task_more : R.layout.widget_task_section);
        if (more) row.setOnClickFillInIntent(R.id.widget_completed_more,
                new Intent().putExtra("operation", "more_completed").putExtra("session_epoch", epoch));
        return row;
    }
    private static Instant due(JSONObject item) {
        return CalendarRefresh.time(item, "due_at", Instant.MAX);
    }

    private static LocalDate sunday(LocalDate date) { return date.minusDays(date.getDayOfWeek().getValue() % 7); }
    private static String format(LocalDate date, String pattern) { return date.format(DateTimeFormatter.ofPattern(pattern, Locale.KOREAN)); }

    private static boolean occurs(JSONObject item, LocalDate date, ZoneId zone) {
        return CalendarRefresh.time(item, "start_at", Instant.MAX).isBefore(date.plusDays(1).atStartOfDay(zone).toInstant())
                && CalendarRefresh.time(item, "end_at", Instant.MIN).isAfter(date.atStartOfDay(zone).toInstant());
    }

    private static PendingIntent open(Context context, boolean tasks, boolean create) {
        Intent intent = tasks ? CalendarActivity.taskIntent(context, "", create) : new Intent(context, CalendarActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, create ? 3 : tasks ? 2 : 1, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String filterKey(int id, String filter) {
        return "widget_filter_" + id + "_" + filter;
    }

    private static void bindFilter(Context context, RemoteViews views, int id, boolean fortnight,
                                   int viewId, String filter, String label, boolean enabled) {
        views.setTextViewText(viewId, (enabled ? "☑ " : "☐ ") + label);
        views.setContentDescription(viewId, label + (enabled ? " 표시 중" : " 숨김"));
        Intent toggle = new Intent(context, fortnight ? Fortnight.class : Events.class)
                .setAction(TOGGLE_FILTER).setData(android.net.Uri.parse("oms-filter://" + id + "/" + filter))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("filter", filter);
        views.setOnClickPendingIntent(viewId, PendingIntent.getBroadcast(context, 0, toggle, PendingIntent.FLAG_IMMUTABLE));
    }

    private static boolean taskOccurs(JSONObject item, LocalDate date, LocalDate today, ZoneId zone) {
        Instant deadline = due(item);
        return deadline.equals(Instant.MAX) ? date.equals(today) && "today".equals(item.optString("timing"))
                : deadline.atZone(zone).toLocalDate().equals(date);
    }

    private static void addCalendarItem(Context context, RemoteViews day, JSONObject item, boolean task,
                                        PendingIntent target) {
        RemoteViews title = layout(context, R.layout.widget_cell_event);
        title.setTextViewText(R.id.widget_cell_event, item.optString("title"));
        if (task) {
            title.setInt(R.id.widget_cell_event, "setBackgroundResource", R.drawable.widget_calendar_task);
            title.setTextColor(R.id.widget_cell_event, 0xff35665a);
        }
        title.setOnClickPendingIntent(R.id.widget_cell_event, target);
        day.addView(R.id.widget_cell_events, title);
    }

    private static void grid(Context context, RemoteViews views, int id, List<JSONObject> events,
                             List<JSONObject> tasks, ZoneId zone, LocalDate today, LocalDate selected,
                             boolean month, LocalDate displayMonth, int height) {
        RemoteViews labels = layout(context, R.layout.widget_weekday_row);
        for (int n = 0; n < WEEK.length; n++) {
            RemoteViews label = layout(context, R.layout.widget_weekday_cell);
            label.setTextViewText(R.id.widget_number, WEEK[n]);
            label.setTextColor(R.id.widget_number, dayColor(n));
            labels.addView(R.id.widget_dates, label);
        }
        views.addView(R.id.widget_grid, labels);
        LocalDate first = month ? sunday(displayMonth) : sunday(today);
        LocalDate end = month ? sunday(displayMonth.plusMonths(1).minusDays(1)).plusWeeks(1) : first.plusWeeks(2);
        int rows = (int) java.time.temporal.ChronoUnit.WEEKS.between(first, end);
        // Header 24, weekday strip 22, footer 18, and vertical padding 8 dp.
        // Reserve the full date badge and chip heights so enlarged text never clips.
        int lines = Math.max(0, Math.min(month ? 2 : 6, ((height - 72) / rows - 20) / 18));
        events.sort(Comparator.comparing(e -> CalendarRefresh.time(e, "start_at", Instant.MAX)));
        for (LocalDate start = first; start.isBefore(end); start = start.plusWeeks(1)) {
            RemoteViews row = layout(context, R.layout.widget_date_row);
            for (int offset = 0; offset < 7; offset++) {
                LocalDate date = start.plusDays(offset);
                boolean outside = month && date.getMonth() != displayMonth.getMonth();
                RemoteViews day = cell(context, String.valueOf(date.getDayOfMonth()),
                        date.equals(today), date.equals(selected), false);
                if (!date.equals(today)) day.setTextColor(R.id.widget_number, outside ? 0xff687f99 : dayColor(offset));
                day.setInt(R.id.widget_cell, "setBackgroundResource",
                        outside ? R.drawable.widget_calendar_outside : R.drawable.widget_calendar_day);
                day.setContentDescription(R.id.widget_cell, format(date, "M월 d일 EEEE"));
                PendingIntent target = PendingIntent.getActivity(context, 0,
                        CalendarActivity.dateIntent(context, date), PendingIntent.FLAG_IMMUTABLE);
                day.setOnClickPendingIntent(R.id.widget_cell, target);
                int count = 0;
                for (JSONObject event : events) {
                    if (count >= lines) break;
                    if (!occurs(event, date, zone)) continue;
                    addCalendarItem(context, day, event, false, target);
                    count++;
                }
                for (JSONObject task : tasks) {
                    if (count >= lines) break;
                    if (!taskOccurs(task, date, today, zone)) continue;
                    addCalendarItem(context, day, task, true, target);
                    count++;
                }
                row.addView(R.id.widget_dates, day);
            }
            views.addView(R.id.widget_grid, row);
        }
    }

    private static int dayColor(int day) { return day == 0 ? 0xffD94B55 : day == 6 ? 0xff2563EB : 0xff17243A; }

    private static PendingIntent changeMonth(Context context, int id, int direction) {
        Intent intent = new Intent(context, Events.class).setAction(CHANGE_MONTH)
                .setData(android.net.Uri.parse("oms-month://" + id + "/" + direction))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("direction", direction);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static RemoteViews taskRow(Context context, JSONObject item, ZonedDateTime now, String epoch) {
        RemoteViews row = layout(context, R.layout.widget_task_entry);
        String title = item.optString("title"), id = item.optString("id");
        int priority = CalendarRefresh.priority(item);
        row.setTextViewText(R.id.widget_task_title, title);
        row.setViewVisibility(R.id.widget_priority, priority < 2 ? View.VISIBLE : View.GONE);
        row.setTextColor(R.id.widget_priority, priority == 0 ? 0xffD94B55 : 0xffE5A000);
        row.setContentDescription(R.id.widget_priority, priority == 0 ? "긴급" : "중요");
        Instant deadline = due(item);
        boolean late = deadline.isBefore(now.toInstant());
        String when = deadline.equals(Instant.MAX) ? "예정"
                : deadline.atZone(now.getZone()).toLocalDate().equals(now.toLocalDate()) ? "오늘"
                : format(deadline.atZone(now.getZone()).toLocalDate(), "M.dd");
        row.setTextViewText(R.id.widget_task_due, (late ? "지연 · " : "") + when);
        row.setTextColor(R.id.widget_task_due, late ? 0xffD94B55 : deadline.equals(Instant.MAX) ? 0xff758094 : 0xff2563EB);
        Intent open = new Intent().putExtra("operation", "open").putExtra("task_id", id).putExtra("session_epoch", epoch);
        Intent complete = new Intent().putExtra("operation", "complete").putExtra("task_id", id).putExtra("session_epoch", epoch);
        row.setOnClickFillInIntent(R.id.widget_task_open, open);
        boolean done = item.optBoolean("widget_completed"), processing = item.optBoolean("widget_processing");
        row.setInt(R.id.widget_task_title, "setPaintFlags", android.graphics.Paint.ANTI_ALIAS_FLAG | (done ? android.graphics.Paint.STRIKE_THRU_TEXT_FLAG : 0));
        row.setTextColor(R.id.widget_task_title, done || processing ? 0xff7D8794 : 0xff17243A);
        row.setImageViewResource(R.id.widget_checkbox, done ? R.drawable.widget_checkbox_done : R.drawable.widget_checkbox);
        if (done || processing) {
            row.setViewVisibility(R.id.widget_priority, View.GONE);
            row.setTextViewText(R.id.widget_task_due, processing ? "처리 중" : "완료");
            row.setTextColor(R.id.widget_task_due, 0xff7D8794);
        }
        row.setOnClickFillInIntent(R.id.widget_complete, done || processing ? open : complete);
        row.setContentDescription(R.id.widget_task_open, (priority < 2 ? priority == 0 ? "긴급 · " : "중요 · " : "") + title + " 상세 열기");
        row.setContentDescription(R.id.widget_complete, title + (processing ? " 완료 처리 중" : done ? " 완료됨 · 상세 열기" : " 완료"));
        return row;
    }

    private static RemoteViews cell(Context context, String value, boolean today, boolean selected, boolean dot) {
        RemoteViews cell = layout(context, R.layout.widget_date_cell);
        cell.setTextViewText(R.id.widget_number, value);
        cell.setViewVisibility(R.id.widget_dot, View.GONE);
        cell.setInt(R.id.widget_number, "setBackgroundResource", today ? R.drawable.widget_today : selected ? R.drawable.widget_selected : 0);
        cell.setTextColor(R.id.widget_number, today ? 0xffffffff : 0xff17254b);
        return cell;
    }

    private static void entry(Context context, RemoteViews views, String marker, String title, String status, String when) {
        RemoteViews row = layout(context, R.layout.widget_entry);
        row.setTextViewText(R.id.widget_marker, marker);
        row.setTextViewText(R.id.widget_entry_title, title);
        row.setTextViewText(R.id.widget_status, status);
        row.setTextViewText(R.id.widget_when, when);
        row.setViewVisibility(R.id.widget_status, status.isEmpty() ? View.GONE : View.VISIBLE);
        row.setViewVisibility(R.id.widget_when, when.isEmpty() ? View.GONE : View.VISIBLE);
        if ("지연".equals(status)) row.setTextColor(R.id.widget_status, 0xffa54113);
        views.addView(R.id.widget_entries, row);
    }
}
