package com.omgworks.calendar;

import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.*;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.Shadows;
import java.time.ZonedDateTime;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public class CalendarWidgetsTest {
    private Context context;
    private final ZonedDateTime now = ZonedDateTime.parse("2026-11-24T16:50:00+09:00[Asia/Seoul]");
    private String id(int n) { return String.format("00000000-0000-4000-8000-%012d", n); }
    @Before public void setup() {
        context = RuntimeEnvironment.getApplication();
        CalendarRefresh.preferences(context).edit().clear().putString("token", "test-session").putString("role", "owner").putString("id","owner-a").commit();
        WidgetTasks.epoch(context);
    }
    private JSONObject task(int n, String title, String due, String priority) throws Exception {
        return new JSONObject().put("id", id(n)).put("title", title).put("due_at", due).put("priority", priority).put("private_owner_id","owner-a");
    }
    private void tasks(JSONObject... rows) {
        JSONArray data = new JSONArray(); for (JSONObject row : rows) data.put(row);
        CalendarRefresh.preferences(context).edit().putString("widget_tasks", data.toString()).commit();
    }
    private RemoteViews remote(boolean tasks, int height) { return CalendarWidgets.buildViews(context, 42, tasks, height, now); }
    private View apply(RemoteViews views) { return views.apply(context, new FrameLayout(context)); }
    private ViewGroup group(View root, int id) { return (ViewGroup) root.findViewById(id); }
    private String text(View root, int id) { return ((TextView) root.findViewById(id)).getText().toString(); }
    private TaskWidgetService.Factory factory() { TaskWidgetService.Factory f=new TaskWidgetService.Factory(context);f.onCreate();return f; }
    private void measure(View root, int width, int height) {
        float d=context.getResources().getDisplayMetrics().density;
        root.measure(View.MeasureSpec.makeMeasureSpec(Math.round(width*d),View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(Math.round(height*d),View.MeasureSpec.EXACTLY));
        root.layout(0,0,root.getMeasuredWidth(),root.getMeasuredHeight());
    }
    @Test public void allRowsAvailableBeyondVisibleHeightAndDuplicateTitlesKept() throws Exception {
        JSONArray rows=new JSONArray();for(int i=1;i<=50;i++)rows.put(task(i,"동일 제목","", "normal"));rows.put(rows.get(0));
        CalendarRefresh.preferences(context).edit().putString("widget_tasks",rows.toString()).commit();
        TaskWidgetService.Factory f=factory();assertEquals(50,f.getCount());assertNotEquals(f.getItemId(0),f.getItemId(1));
        assertEquals("동일 제목",text(apply(f.getViewAt(49)),R.id.widget_task_title));
        View root=apply(remote(true,96));assertTrue(root.findViewById(R.id.widget_task_list) instanceof ListView);
        assertEquals("50",text(root,R.id.widget_count));assertEquals(0,group(root,R.id.widget_entries).getChildCount());
        for(int i=0;i<20;i++)remote(true,180).reapply(context,root);
        assertEquals(0,group(root,R.id.widget_entries).getChildCount());assertEquals(50,factory().getCount());
    }
    @Test public void importantAndUrgentShownIndependentlyOfDates() throws Exception {
        for(String priority:new String[]{"important","urgent","normal"})for(String due:new String[]{"","2026-11-20T00:00:00Z","2026-11-24T23:00:00Z"}){
            View row=apply(CalendarWidgets.taskRow(context,task(1,"업무",due,priority),now,WidgetTasks.epoch(context)));
            assertEquals(priority.equals("normal")?View.GONE:View.VISIBLE,row.findViewById(R.id.widget_priority).getVisibility());
            if(!priority.equals("normal"))assertEquals("★",text(row,R.id.widget_priority));
            assertTrue(row.findViewById(R.id.widget_complete).getContentDescription().toString().contains("완료"));
            measure(row,320,44);float d=context.getResources().getDisplayMetrics().density;
            assertEquals(Math.round(16.5f*d),row.findViewById(R.id.widget_checkbox).getWidth());
            assertTrue(row.findViewById(R.id.widget_complete).getWidth()>=40*d);
        }
    }
    @Test public void overdueThenImportantThenNearestDeadline() throws Exception {
        tasks(task(1,"나중","2026-11-30T14:59:59Z","normal"),task(2,"중요","2026-11-29T14:59:59Z","important"),task(3,"지연","2026-11-22T14:59:59Z","normal"),task(4,"가까움","2026-11-25T14:59:59Z","normal"));
        String[] expected={"지연","중요","가까움","나중"};int i=0;
        for(JSONObject item:CalendarWidgets.sortedTasks(CalendarRefresh.preferences(context),now))assertEquals(expected[i++],item.optString("title"));
    }
    @Test public void completionMovesBelowActiveThenRemainsCheckedAfterSuccess() throws Exception {
        tasks(task(1,"업무","","normal"));String epoch=WidgetTasks.epoch(context);
        assertTrue(WidgetTasks.enqueue(context,id(1),epoch));assertFalse(WidgetTasks.enqueue(context,id(1),epoch));assertEquals(1,factory().getCount());
        assertEquals("처리 중",text(apply(factory().getViewAt(0)),R.id.widget_task_due));
        assertTrue(WidgetTasks.pending(CalendarRefresh.preferences(context)).contains(id(1)));
        WidgetTasks.process(context,(name,body)->{assertEquals("calendar_private_items_action",name);assertEquals(id(1),body.getJSONObject("p_item").getString("id"));return new JSONObject().put("ok",true);});
        assertTrue(WidgetTasks.pending(CalendarRefresh.preferences(context)).isEmpty());assertTrue(WidgetTasks.find(CalendarRefresh.preferences(context),id(1)).getBoolean("widget_completed"));
        assertEquals(3,factory().getCount());
        assertEquals("최근 완료",text(apply(factory().getViewAt(0)),R.id.widget_completed_heading));
        View completed=apply(factory().getViewAt(1));assertEquals("완료",text(completed,R.id.widget_task_due));
        assertTrue((((TextView)completed.findViewById(R.id.widget_task_title)).getPaintFlags()&android.graphics.Paint.STRIKE_THRU_TEXT_FLAG)!=0);
        assertFalse(WidgetTasks.enqueue(context,id(1),epoch));
    }
    @Test public void failureRestoresTaskAndStaffUsesStaffApi() throws Exception {
        CalendarRefresh.preferences(context).edit().putString("role","staff").commit();tasks(task(1,"업무","","normal"));
        WidgetTasks.enqueue(context,id(1),WidgetTasks.epoch(context));
        WidgetTasks.process(context,(name,body)->{assertEquals("complete_mission",name);assertEquals(id(1),body.getString("p_mission_id"));return new JSONObject().put("ok",false);});
        assertEquals(1,factory().getCount());assertTrue(WidgetTasks.pending(CalendarRefresh.preferences(context)).isEmpty());
    }
    @Test public void staleSessionUnknownIdsAndRequiredPhotosCannotComplete() throws Exception {
        tasks(task(1,"사진 필수","","normal").put("photo_required",true));String epoch=WidgetTasks.epoch(context);
        assertFalse(WidgetTasks.enqueue(context,id(1),epoch));assertFalse(WidgetTasks.enqueue(context,id(2),epoch));assertFalse(WidgetTasks.enqueue(context,id(1),"old"));
        CalendarRefresh.clear(context);assertFalse(WidgetTasks.current(context,epoch));assertEquals(0,factory().getCount());
    }
    @Test public void accountSwitchDuringNetworkCannotRemoveNewAccountTask() throws Exception {
        tasks(task(1,"업무","","normal"));WidgetTasks.enqueue(context,id(1),WidgetTasks.epoch(context));
        WidgetTasks.process(context,(name,body)->{CalendarRefresh.preferences(context).edit().putString(WidgetTasks.EPOCH,"new-account").putString("token","different").commit();return new JSONObject().put("ok",true);});
        assertNotNull(WidgetTasks.find(CalendarRefresh.preferences(context),id(1)));
    }
    @Test public void itemClickOpensExactTaskWithoutCalendar() throws Exception {
        tasks(task(1,"업무","","normal"));
        Intent tap=new Intent(context,CalendarWidgets.Tasks.class).setAction(CalendarWidgets.TASK_ACTION).putExtra("task_id",id(1)).putExtra("session_epoch",WidgetTasks.epoch(context)).putExtra("operation","open");
        new CalendarWidgets.Tasks().onReceive(context,tap);Intent activity=Shadows.shadowOf((android.app.Application)context).getNextStartedActivity();
        assertNotNull(activity);assertTrue(activity.getBooleanExtra("tasks",false));assertEquals(id(1),activity.getStringExtra("task_id"));assertTrue(CalendarActivity.taskUrl(activity).contains("task="+id(1)));assertTrue(CalendarActivity.taskUrl(activity).contains("app=todo"));
        assertFalse(CalendarActivity.taskUrl(new Intent().putExtra("task_id","javascript:alert(1)")).contains("task="));
    }
    @Test public void latestThreeCompletedFollowActiveWithMoreAndStableIds() throws Exception {
        tasks(task(1,"진행 중","","normal"),
                task(2,"오래된 완료","","urgent").put("widget_completed",true).put("widget_completed_at","2026-11-20T00:00:00Z"),
                task(3,"최근 3","","normal").put("widget_completed",true).put("widget_completed_at","2026-11-21T00:00:00Z"),
                task(4,"최근 2","","normal").put("widget_completed",true).put("widget_completed_at","2026-11-22T00:00:00Z"),
                task(5,"최근 1","","normal").put("widget_completed",true).put("widget_completed_at","2026-11-23T00:00:00Z"));
        TaskWidgetService.Factory f=factory();assertEquals(6,f.getCount());assertEquals(3,f.getViewTypeCount());
        assertEquals("진행 중",text(apply(f.getViewAt(0)),R.id.widget_task_title));
        for(int n=1;n<=3;n++)assertEquals("최근 "+n,text(apply(f.getViewAt(n+1)),R.id.widget_task_title));
        assertEquals("더보기 ›",text(apply(f.getViewAt(5)),R.id.widget_completed_more));
        java.util.Set<Long> ids=new java.util.HashSet<>();for(int n=0;n<f.getCount();n++)assertTrue(ids.add(f.getItemId(n)));
        assertEquals(1,CalendarWidgets.sortedTasks(CalendarRefresh.preferences(context),now).size());
        long firstCompleted=f.getItemId(2);f.onDataSetChanged();assertEquals(firstCompleted,f.getItemId(2));
    }
    @Test public void completedFiltersAndMorePreserveWidgetSelection() throws Exception {
        android.content.SharedPreferences p=CalendarRefresh.preferences(context);
        p.edit().putString(TaskWidgetFilters.key(p,42,"scope"),"business").putString(TaskWidgetFilters.key(p,42,"property"),id(90))
                .putInt(TaskWidgetFilters.key(p,42,"roles"),1).commit();
        JSONObject mine=task(1,"이 지점 관리자 완료","","normal").put("property_id",id(90)).put("widget_completed",true);
        JSONObject elsewhere=task(2,"다른 지점","","normal").put("property_id",id(91)).put("widget_completed",true);
        JSONObject personal=task(3,"개인","","normal").put("task_scope","personal").put("widget_completed",true);
        JSONObject staff=task(4,"직원","","normal").put("property_id",id(90)).put("widget_completed",true);staff.remove("private_owner_id");
        tasks(mine,elsewhere,personal,staff);
        TaskWidgetService.Factory f=new TaskWidgetService.Factory(context,42);f.onCreate();assertEquals(3,f.getCount());
        assertEquals("이 지점 관리자 완료",text(apply(f.getViewAt(1)),R.id.widget_task_title));
        Intent tap=new Intent(context,CalendarWidgets.Tasks.class).setAction(CalendarWidgets.TASK_ACTION)
                .putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID,42).putExtra("session_epoch",WidgetTasks.epoch(context)).putExtra("operation","more_completed");
        new CalendarWidgets.Tasks().onReceive(context,tap);
        Intent launch=Shadows.shadowOf((android.app.Application)context).getNextStartedActivity();assertNotNull(launch);
        String url=CalendarActivity.taskUrl(launch);assertTrue(url.contains("task_view=completed"));assertTrue(url.contains("task_property="+id(90)));
        assertTrue(url.contains("task_scope=business"));assertTrue(url.contains("task_roles=1"));assertFalse(url.contains("task="));
        p.edit().remove(TaskWidgetFilters.key(p,42,"property")).commit();
        assertTrue(CalendarActivity.taskUrl(CalendarWidgets.completedTaskIntent(context,42)).contains("task_property=all"));
        CalendarRefresh.clear(context);new CalendarWidgets.Tasks().onReceive(context,tap);
        assertNull(Shadows.shadowOf((android.app.Application)context).getNextStartedActivity());assertEquals(0,factory().getCount());
    }
    @Test public void remoteCompletionTimestampUsesActualCompleterAndSurvivesProjection() throws Exception {
        JSONObject item=task(1,"공동 완료","","normal").put("completion_mode","all").put("target_count",2).put("completed_count",2)
                .put("completion_employee_ids",new JSONArray().put("a").put("b"))
                .put("completions",new JSONArray().put(new JSONObject().put("employee_id","a").put("completed_at","2026-11-22T00:00:00Z"))
                        .put(new JSONObject().put("employee_id","b").put("completed_at","2026-11-23T00:00:00Z")));
        CalendarRefresh.normalizeCompletion(item,"a");assertEquals("2026-11-22T00:00:00Z",item.getString("widget_completed_at"));
        CalendarRefresh.normalizeCompletion(item,"");assertEquals("2026-11-23T00:00:00Z",item.getString("widget_completed_at"));
        JSONObject projected=CalendarRefresh.widgetData(java.util.Arrays.asList(item),true).getJSONObject(0);
        assertTrue(projected.getBoolean("widget_completed"));assertEquals(item.getString("widget_completed_at"),projected.getString("widget_completed_at"));
        item.put("owner_completed_at","2026-11-24T00:00:00Z");CalendarRefresh.normalizeCompletion(item,"");
        assertEquals("2026-11-24T00:00:00Z",item.getString("widget_completed_at"));
        item.remove("owner_completed_at");item.put("completed_count",1);CalendarRefresh.normalizeCompletion(item,"");assertFalse(item.getBoolean("widget_completed"));
        item.put("completion_mode","any");CalendarRefresh.normalizeCompletion(item,"");assertTrue(item.getBoolean("widget_completed"));
    }
    @Test public void recycledCompletedRowRestoresActiveAppearance() throws Exception {
        JSONObject done=task(1,"완료","","urgent").put("widget_completed",true),active=task(2,"진행","","important");
        View row=apply(CalendarWidgets.taskRow(context,done,now,WidgetTasks.epoch(context)));
        assertEquals(View.GONE,row.findViewById(R.id.widget_priority).getVisibility());
        CalendarWidgets.taskRow(context,active,now,WidgetTasks.epoch(context)).reapply(context,row);
        assertEquals(0,((TextView)row.findViewById(R.id.widget_task_title)).getPaintFlags()&android.graphics.Paint.STRIKE_THRU_TEXT_FLAG);
        assertEquals(0xff17243A,((TextView)row.findViewById(R.id.widget_task_title)).getCurrentTextColor());
        assertEquals(View.VISIBLE,row.findViewById(R.id.widget_priority).getVisibility());assertEquals("예정",text(row,R.id.widget_task_due));
    }
    @Test public void completingOneOfTwoTasksMovesItBelowTheOther() throws Exception {
        tasks(task(1,"완료할 작업","","normal"),task(2,"남은 작업","","normal"));
        WidgetTasks.enqueue(context,id(1),WidgetTasks.epoch(context));
        TaskWidgetService.Factory f=factory();assertEquals(2,f.getCount());
        assertEquals("남은 작업",text(apply(f.getViewAt(0)),R.id.widget_task_title));assertEquals("처리 중",text(apply(f.getViewAt(1)),R.id.widget_task_due));
        WidgetTasks.process(context,(name,body)->new JSONObject().put("ok",true));
        assertEquals("남은 작업",text(apply(factory().getViewAt(0)),R.id.widget_task_title));assertEquals(4,factory().getCount());
    }
    @Test public void resizingReplacesCalendarAndPreservesSelectedMonth() {
        View root=apply(remote(false,300));
        for(int cycle=0;cycle<8;cycle++)for(int h:new int[]{300,200,120,200,300}){
            remote(false,h).reapply(context,root);assertEquals(h==300?6:3,group(root,R.id.widget_grid).getChildCount());
        }
        CalendarRefresh.preferences(context).edit().putString("widget_month_42","2026-12-01").commit();remote(false,300).reapply(context,root);assertEquals("2026년 12월",text(root,R.id.widget_title));assertEquals(0,group(root,R.id.widget_entries).getChildCount());
        CalendarRefresh.preferences(context).edit().remove("token").commit();remote(false,300).reapply(context,root);assertEquals(0,group(root,R.id.widget_grid).getChildCount());assertEquals("앱에서 로그인하면 표시됩니다.",text(root,R.id.widget_entry_title));
    }
    @Test public void monthFillsHeightAndSixWeekMonthFits() {
        for(int height:new int[]{240,300,400}){
            RemoteViews views=CalendarWidgets.buildViews(context,42,false,height,ZonedDateTime.parse("2026-05-10T12:00:00+09:00[Asia/Seoul]"));View root=apply(views);measure(root,320,height);
            assertEquals(root.getHeight()-root.getPaddingBottom(),root.findViewById(R.id.widget_filters).getBottom());
        }
    }
    @Test public void monthShowsAdjacentDaysAndFilteredItemsWithoutClipping() throws Exception {
        android.content.SharedPreferences prefs = CalendarRefresh.preferences(context);
        prefs.edit().putString("widget_month_42","2026-11-01")
                .putString("widget_events",new JSONArray().put(new JSONObject()
                        .put("title","사업자등록").put("start_at","2026-11-23T01:00:00Z")
                        .put("end_at","2026-11-23T02:00:00Z")).toString()).commit();
        tasks(task(1,"서류 준비","2026-11-23T14:00:00Z","normal"));
        View root = apply(remote(false,300));
        measure(root,320,300);
        ViewGroup grid = group(root,R.id.widget_grid);
        View november23 = ((ViewGroup)grid.getChildAt(4)).getChildAt(1);
        assertEquals("사업자등록",text(november23,R.id.widget_cell_event));
        View chip = november23.findViewById(R.id.widget_cell_event);
        assertTrue(chip.getHeight() >= Math.ceil(((TextView)chip).getPaint().getFontSpacing()));
        assertEquals("1",text(((ViewGroup)grid.getChildAt(5)).getChildAt(2),R.id.widget_number));
        assertEquals("12월 1일 화요일",((ViewGroup)grid.getChildAt(5)).getChildAt(2).getContentDescription().toString());
        assertEquals("☑ 일정",text(root,R.id.widget_filter_events));
        prefs.edit().putBoolean("widget_filter_42_events",false).commit();
        remote(false,300).reapply(context,root);
        november23 = ((ViewGroup)group(root,R.id.widget_grid).getChildAt(4)).getChildAt(1);
        assertEquals("서류 준비",text(november23,R.id.widget_cell_event));
        assertEquals("☐ 일정",text(root,R.id.widget_filter_events));
        prefs.edit().putBoolean("widget_filter_42_tasks",false).commit();
        remote(false,300).reapply(context,root);
        november23 = ((ViewGroup)group(root,R.id.widget_grid).getChildAt(4)).getChildAt(1);
        assertEquals(0,group(november23,R.id.widget_cell_events).getChildCount());
    }
    @Test public void largerCalendarLabelsAndChipsFitCompactAndSixWeekLayouts() throws Exception {
        android.content.SharedPreferences prefs = CalendarRefresh.preferences(context);
        for (String month : new String[]{"2026-11-01", "2026-05-01"}) {
            JSONArray events = new JSONArray();
            for (int i = 0; i < 8; i++) events.put(new JSONObject().put("title", "사업자등록 " + i)
                    .put("start_at", month + "T01:00:00Z").put("end_at", month + "T02:00:00Z"));
            prefs.edit().putString("widget_month_42", month).putString("widget_events", events.toString()).commit();
            for (int height : new int[]{240, 300, 360}) {
                View root = apply(remote(false, height)); measure(root, 320, height);
                ViewGroup grid = group(root, R.id.widget_grid);
                for (int r = 0; r < grid.getChildCount(); r++) {
                    ViewGroup row = (ViewGroup) grid.getChildAt(r);
                    for (int c = 0; c < row.getChildCount(); c++) {
                        View day = row.getChildAt(c);
                        TextView label = r == 0 ? (TextView) day : day.findViewById(R.id.widget_number);
                        assertTrue("date/weekday text fits", label.getHeight() >= Math.ceil(label.getPaint().getFontSpacing()));
                        if (r == 0) continue;
                        ViewGroup chips = group(day, R.id.widget_cell_events);
                        assertTrue("items stay inside date cell", chips.getBottom() <= day.getHeight());
                        for (int n = 0; n < chips.getChildCount(); n++) {
                            TextView chip = (TextView) chips.getChildAt(n);
                            assertTrue("event text fits", chip.getHeight() >= Math.ceil(chip.getPaint().getFontSpacing()));
                        }
                    }
                }
            }
        }
    }
    @Test public void taskFiltersAreIndependentAndPersonalIgnoresBusinessFilters() throws Exception {
        android.content.SharedPreferences p=CalendarRefresh.preferences(context);
        JSONObject personal=task(1,"개인","","normal").put("task_scope","personal").put("property_id","old-branch");
        JSONObject admin=task(2,"사업 관리자","","normal").put("property_id","a");
        JSONObject staff=task(3,"직원 업무","","normal").put("property_id","b");staff.remove("private_owner_id");
        JSONObject other=task(4,"다른 계정","","normal").put("task_scope","personal").put("private_owner_id","owner-b");
        tasks(personal,admin,staff,other);
        p.edit().putString(TaskWidgetFilters.key(p,42,"scope"),"personal").putString(TaskWidgetFilters.key(p,42,"property"),"missing")
                .putInt(TaskWidgetFilters.key(p,42,"roles"),0).putString(TaskWidgetFilters.key(p,43,"property"),"b").putInt(TaskWidgetFilters.key(p,43,"roles"),2).commit();
        assertEquals("개인",CalendarWidgets.filteredTasks(p,now,42).get(0).optString("title"));
        assertEquals(1,CalendarWidgets.filteredTasks(p,now,42).size());
        assertEquals("직원 업무",CalendarWidgets.filteredTasks(p,now,43).get(0).optString("title"));
        TaskWidgetService.Factory filtered=new TaskWidgetService.Factory(context,42);filtered.onCreate();assertEquals(1,filtered.getCount());
    }
    @Test public void taskHeaderFitsNarrowWidgetAndHidesBusinessPickersInPersonalMode() throws Exception {
        android.content.SharedPreferences p=CalendarRefresh.preferences(context);
        p.edit().putString("widget_properties",new JSONArray().put(new JSONObject().put("property_id","a").put("property_name","서울네스트 아주 긴 지점명")).toString())
                .putString(TaskWidgetFilters.key(p,42,"property"),"a").commit();
        for(String scope:new String[]{"business","personal","business"}){
            p.edit().putString(TaskWidgetFilters.key(p,42,"scope"),scope).commit();
            View root=apply(remote(true,180));measure(root,220,180);
            assertEquals("To do",text(root,R.id.widget_task_heading));
            assertEquals(View.GONE,root.findViewById(R.id.widget_count).getVisibility());
            assertEquals(scope.equals("personal")?View.GONE:View.VISIBLE,root.findViewById(R.id.widget_task_property).getVisibility());
            assertEquals(scope.equals("personal")?View.GONE:View.VISIBLE,root.findViewById(R.id.widget_task_roles).getVisibility());
            ViewGroup header=group(root,R.id.widget_task_header);
            for(int n=0;n<header.getChildCount();n++){View v=header.getChildAt(n);if(v.getVisibility()!=View.GONE)assertTrue("header stays in bounds",v.getRight()<=header.getWidth());}
        }
        p.edit().putString("id","owner-b").commit();assertEquals("business",TaskWidgetFilters.scope(p,42));assertEquals("",TaskWidgetFilters.property(p,42));
    }
    @Test public void ownerCompletesSharedTaskUsingMissionApi() throws Exception {
        JSONObject item=task(1,"공동 업무","","normal");item.remove("private_owner_id");tasks(item);
        assertTrue(WidgetTasks.enqueue(context,id(1),WidgetTasks.epoch(context)));
        WidgetTasks.process(context,(name,body)->{assertEquals("complete_mission",name);assertEquals(id(1),body.getString("p_mission_id"));return new JSONObject().put("ok",true);});
        assertEquals(3,factory().getCount());
        assertEquals("완료",text(apply(factory().getViewAt(1)),R.id.widget_task_due));
    }
    @Test @Config(sdk=35,qualifiers="xhdpi") @org.robolectric.annotation.GraphicsMode(org.robolectric.annotation.GraphicsMode.Mode.NATIVE)
    public void dropdownHeaderKeepsFullTitleAndArrowsAtLargerFontScales() throws Exception {
        Context original=context;
        android.content.SharedPreferences p=CalendarRefresh.preferences(context);
        p.edit().putString("widget_properties",new JSONArray().put(new JSONObject().put("property_id","a").put("property_name","서울네스트 아주 긴 지점명")).toString()).commit();
        java.io.File folder=new java.io.File("build/widget-previews");assertTrue(folder.mkdirs()||folder.isDirectory());
        for(float scale:new float[]{1f,1.3f,1.5f})for(int width:new int[]{220,250,320})for(String scope:new String[]{"business","personal"})for(int roles:new int[]{1,3}){
            android.content.res.Configuration config=new android.content.res.Configuration(original.getResources().getConfiguration());
            config.fontScale=scale;context=original.createConfigurationContext(config);
            p.edit().putString(TaskWidgetFilters.key(p,42,"scope"),scope).putInt(TaskWidgetFilters.key(p,42,"roles"),roles)
                    .putString(TaskWidgetFilters.key(p,42,"property"),width==320?"a":"").commit();
            View root=apply(remote(true,180));measure(root,width,180);
            TextView heading=root.findViewById(R.id.widget_task_heading);
            assertEquals("To do",heading.getText().toString());
            assertTrue("full title fits at width="+width+" scale="+scale,heading.getPaint().measureText("To do")<=heading.getWidth()-heading.getCompoundPaddingLeft()-heading.getCompoundPaddingRight());
            ViewGroup header=group(root,R.id.widget_task_header);
            int right=0;
            for(int n=0;n<header.getChildCount();n++){
                View v=header.getChildAt(n);if(v.getVisibility()==View.GONE)continue;
                assertTrue("controls do not overlap",v.getLeft()>=right);right=v.getRight();
                assertTrue("header stays inside widget",right<=header.getWidth());
            }
            assertEquals("compose stays at right edge",header.getWidth(),root.findViewById(R.id.widget_action).getRight());
            for(int field:new int[]{R.id.widget_task_scope,R.id.widget_task_property,R.id.widget_task_roles}){
                TextView picker=root.findViewById(field);if(picker.getVisibility()==View.GONE)continue;
                assertNotNull("dropdown has a visible button background",picker.getBackground());
                assertNotNull("arrow remains separate from truncated label",picker.getCompoundDrawablesRelative()[2]);
                if(field!=R.id.widget_task_property)assertTrue("scope/role label fits",picker.getPaint().measureText(picker.getText().toString())<=picker.getWidth()-picker.getCompoundPaddingLeft()-picker.getCompoundPaddingRight());
            }
            if(width==250&&roles==3){
                android.graphics.Bitmap image=android.graphics.Bitmap.createBitmap(root.getWidth(),root.getHeight(),android.graphics.Bitmap.Config.ARGB_8888);root.draw(new android.graphics.Canvas(image));
                try(java.io.FileOutputStream out=new java.io.FileOutputStream(new java.io.File(folder,"dropdown-"+scope+"-font-"+scale+".png"))){image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);}
            }
        }
        context=original;
    }
    @Test @Config(sdk=35,qualifiers="xhdpi") @org.robolectric.annotation.GraphicsMode(org.robolectric.annotation.GraphicsMode.Mode.NATIVE)
    public void renderCompletedWidgetPreviews() throws Exception {
        tasks(task(1,"예약 일정 확인","","important"),
                task(2,"최근 완료된 작업","","normal").put("widget_completed",true).put("widget_completed_at","2026-11-24T00:00:00Z"),
                task(3,"도착 안내 확인","","normal").put("widget_completed",true).put("widget_completed_at","2026-11-23T00:00:00Z"),
                task(4,"객실 점검","","normal").put("widget_completed",true).put("widget_completed_at","2026-11-22T00:00:00Z"));
        java.io.File folder=new java.io.File("build/widget-previews");assertTrue(folder.mkdirs()||folder.isDirectory());
        for(int width:new int[]{220,320}) {
            View root=apply(remote(true,300));bindPreviewRows(root);measure(root,width,300);
            android.graphics.Bitmap bitmap=android.graphics.Bitmap.createBitmap(root.getWidth(),root.getHeight(),android.graphics.Bitmap.Config.ARGB_8888);
            root.draw(new android.graphics.Canvas(bitmap));
            try(java.io.FileOutputStream out=new java.io.FileOutputStream(new java.io.File(folder,"todo-completed-"+width+".png"))){bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);}
        }
    }
    private void bindPreviewRows(View root){
        TaskWidgetService.Factory f=factory();ListView list=root.findViewById(R.id.widget_task_list);
        list.setAdapter(new BaseAdapter(){public int getCount(){return f.getCount();}public Object getItem(int p){return p;}public long getItemId(int p){return f.getItemId(p);}public View getView(int p,View convert,ViewGroup parent){return f.getViewAt(p).apply(context,parent);}});
    }
    @Test @Config(sdk=35,qualifiers="xhdpi") @org.robolectric.annotation.GraphicsMode(org.robolectric.annotation.GraphicsMode.Mode.NATIVE)
    public void renderActualWidgetPreviews() throws Exception {
        tasks(task(1,"연남동 사업자 확인","2026-11-30T14:59:59Z","important"),task(2,"비자 마무리","","normal"),task(3,"프렌즈아고다 계좌","","normal"),task(4,"Vrbo 계좌등록","","important"),task(5,"연남 사업자 업종 추가","","normal"),task(6,"요금제 홈페이지설정","","normal"),task(7,"스크롤 아래 항목","","normal"));
        CalendarRefresh.preferences(context).edit().putString("widget_events",new JSONArray()
                .put(new JSONObject().put("title","사업자등록").put("start_at","2026-11-23T01:00:00Z").put("end_at","2026-11-23T02:00:00Z"))
                .put(new JSONObject().put("title","11시 서울역").put("start_at","2026-11-24T02:00:00Z").put("end_at","2026-11-24T03:00:00Z")).toString()).commit();
        java.io.File folder=new java.io.File("build/widget-previews");assertTrue(folder.mkdirs()||folder.isDirectory());
        for(boolean todo:new boolean[]{false,true})for(int width:new int[]{250,320}){
            int height=todo?300:280;View root=apply(remote(todo,height));if(todo)bindPreviewRows(root);measure(root,width,height);
            android.graphics.Bitmap image=android.graphics.Bitmap.createBitmap(root.getWidth(),root.getHeight(),android.graphics.Bitmap.Config.ARGB_8888);root.draw(new android.graphics.Canvas(image));
            try(java.io.FileOutputStream out=new java.io.FileOutputStream(new java.io.File(folder,(todo?"todo-":"calendar-")+width+".png"))){image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);}
        }
    }
}
