package com.omgworks.calendar;

import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

/** Filters belong to a widget AND a signed-in account, never to the shared collection. */
final class TaskWidgetFilters {
    static String key(SharedPreferences p, int id, String field) {
        return "todo_filter_" + p.getString("role", "") + "_" + p.getString("id", "") + "_" + id + "_" + field;
    }
    static String scope(SharedPreferences p, int id) {
        return "owner".equals(p.getString("role", "")) && "personal".equals(p.getString(key(p,id,"scope"), "business")) ? "personal" : "business";
    }
    static String property(SharedPreferences p,int id) { return p.getString(key(p,id,"property"), ""); }
    static int roles(SharedPreferences p,int id) { return p.getInt(key(p,id,"roles"),3)&3; }
    static String itemScope(JSONObject item) { return "personal".equals(item.optString("task_scope")) ? "personal" : "business"; }
    static boolean privateItem(JSONObject item) { return !item.isNull("private_owner_id") && !item.optString("private_owner_id").isEmpty(); }
    static List<JSONObject> properties(SharedPreferences p) {
        try { return CalendarRefresh.rows(new JSONArray(p.getString("widget_properties", "[]"))); }
        catch(Exception ignored) { return new ArrayList<>(); }
    }
    static String propertyLabel(SharedPreferences p,int id) {
        String selected=property(p,id); if(selected.isEmpty())return "전체";
        for(JSONObject item:properties(p))if(selected.equals(item.optString("property_id")))return item.optString("property_name", "지점");
        return "지점 재선택";
    }
    static String roleLabel(SharedPreferences p,int id) {
        switch(roles(p,id)){case 1:return "관리자";case 2:return "직원";case 3:return "관리자·직원";default:return "대상 없음";}
    }
    static boolean matches(SharedPreferences p,int id,JSONObject item) {
        String scope=scope(p,id);
        if(!scope.equals(itemScope(item)))return false;
        if(scope.equals("personal"))return privateItem(item) && p.getString("id", "").equals(item.optString("private_owner_id"));
        String selected=property(p,id);
        return (selected.isEmpty()||selected.equals(item.optString("property_id"))) && (roles(p,id)&(privateItem(item)?1:2))!=0;
    }
}
