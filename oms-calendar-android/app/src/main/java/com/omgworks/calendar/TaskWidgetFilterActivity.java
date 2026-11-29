package com.omgworks.calendar;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.SharedPreferences;
import android.os.Bundle;
import org.json.JSONObject;
import java.util.List;

/** A small native picker above the launcher; RemoteViews cannot host a Spinner popup. */
public final class TaskWidgetFilterActivity extends Activity {
    private int widget;
    private SharedPreferences prefs;
    private String epoch;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs=CalendarRefresh.preferences(this);epoch=getIntent().getStringExtra("epoch");
        widget=getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,-1);
        AppWidgetProviderInfo info=AppWidgetManager.getInstance(this).getAppWidgetInfo(widget);
        if(!WidgetTasks.current(this,epoch)||info==null||!CalendarWidgets.Tasks.class.getName().equals(info.provider.getClassName())){finish();return;}
        String field=getIntent().getStringExtra("filter");
        AlertDialog.Builder dialog=new AlertDialog.Builder(new android.view.ContextThemeWrapper(this,android.R.style.Theme_Material_Light_Dialog_Alert)).setNegativeButton("닫기",(d,w)->finish()).setOnCancelListener(d->finish());
        if("scope".equals(field)){
            if(!"owner".equals(prefs.getString("role",""))){finish();return;}
            String[] values={"business","personal"};
            dialog.setTitle("개인 / 사업").setSingleChoiceItems(new String[]{"사업","개인"},"personal".equals(TaskWidgetFilters.scope(prefs,widget))?1:0,(d,n)->{
                if(valid())prefs.edit().putString(key("scope"),values[n]).apply();changed();
            });
        }else if("property".equals(field)&&!"personal".equals(TaskWidgetFilters.scope(prefs,widget))){
            List<JSONObject> properties=TaskWidgetFilters.properties(prefs);String[] labels=new String[properties.size()+1];labels[0]="전체 지점";
            String selected=TaskWidgetFilters.property(prefs,widget);int checked=selected.isEmpty()?0:-1;
            for(int n=0;n<properties.size();n++){labels[n+1]=properties.get(n).optString("property_name");if(selected.equals(properties.get(n).optString("property_id")))checked=n+1;}
            dialog.setTitle("지점 선택").setSingleChoiceItems(labels,checked,(d,n)->{
                if(valid())prefs.edit().putString(key("property"),n==0?"":properties.get(n-1).optString("property_id")).apply();changed();
            });
        }else if("roles".equals(field)&&!"personal".equals(TaskWidgetFilters.scope(prefs,widget))){
            int mask=TaskWidgetFilters.roles(prefs,widget);boolean[] checked={(mask&1)!=0,(mask&2)!=0};
            dialog.setTitle("담당 구분 · 복수 선택").setMultiChoiceItems(new String[]{"관리자","직원"},checked,(d,n,value)->checked[n]=value)
                    .setPositiveButton("적용",(d,w)->{if(valid())prefs.edit().putInt(key("roles"),(checked[0]?1:0)|(checked[1]?2:0)).apply();changed();});
        }else {finish();return;}
        dialog.show();
    }
    private boolean valid(){return WidgetTasks.current(this,epoch);}
    private String key(String field){return TaskWidgetFilters.key(prefs,widget,field);}
    private void changed(){if(valid()){CalendarWidgets.refresh(this,true);CalendarRefresh.schedule(this,true);}finish();}
}
