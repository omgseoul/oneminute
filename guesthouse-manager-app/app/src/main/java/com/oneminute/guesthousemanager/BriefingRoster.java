package com.oneminute.guesthousemanager;

import android.content.Context;
import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Compact presentation of existing briefing messages; original delivery stays unchanged. */
final class BriefingRoster {
 final String before,heading,after;
 final List<String[]> rows;
 private BriefingRoster(String before,String heading,String after,List<String[]> rows){this.before=before;this.heading=heading;this.after=after;this.rows=rows;}
 static BriefingRoster parse(String raw){
  if(raw==null)return null;
  String[] lines=raw.replace("\\n","\n").split("\n");
  if(lines.length==0||!lines[0].trim().startsWith("[메시지 브리핑]"))return null;
  int start=-1,end=lines.length;
  for(int n=0;n<lines.length;n++){lines[n]=lines[n].trim();if(lines[n].matches("■ 체크인 명단 · [0-9]{4}-[0-9]{2}-[0-9]{2}"))start=n;else if(start>=0&&lines[n].startsWith("■ ")){end=n;break;}}
  if(start<0)return null;
  Pattern pattern=Pattern.compile("^(.+?) · (.+) · (?:[0-9]{4}-[0-9]{2}-[0-9]{2}|미정)~(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|미정) · (.+) · 비번 .+$");
  List<String[]> rows=new ArrayList<>();
  for(int n=start+1;n<end;n++){if(lines[n].isEmpty())continue;Matcher m=pattern.matcher(lines[n]);if(!m.matches())return null;rows.add(new String[]{m.group(1),m.group(2),m.group(3)});}
  if(rows.isEmpty())return null;
  return new BriefingRoster(join(lines,0,start),lines[start].substring(2),join(lines,end,lines.length),rows);
 }
 private static String join(String[] lines,int start,int end){StringBuilder b=new StringBuilder();for(int n=start;n<end;n++){if(b.length()>0)b.append('\n');b.append(lines[n]);}return b.toString().trim();}
 private static TextView text(Context c,String value,int size,boolean bold){return GuestMessageCard.text(c,value,size,bold,Color.rgb(28,51,78));}
 View view(Context c){
  LinearLayout box=new LinearLayout(c);box.setOrientation(LinearLayout.VERTICAL);int pad=GuestMessageCard.dp(c,12);box.setPadding(pad,pad,pad,pad);box.setBackground(GuestMessageCard.round(Color.rgb(244,247,252),18,c));
  if(!before.isEmpty()){TextView t=text(c,before,13,false);t.setPadding(0,0,0,pad);box.addView(t,new LinearLayout.LayoutParams(-1,-2));}
  TextView title=text(c,heading,13,true);title.setSingleLine(true);title.setEllipsize(TextUtils.TruncateAt.END);title.setPadding(0,0,0,GuestMessageCard.dp(c,6));box.addView(title,new LinearLayout.LayoutParams(-1,-2));
  for(String[] data:rows){
   LinearLayout row=new LinearLayout(c);row.setTag("briefing-roster-row");row.setGravity(Gravity.CENTER_VERTICAL);row.setMinimumHeight(GuestMessageCard.dp(c,34));
   TextView room=text(c,data[0],13,true);room.setSingleLine(true);room.setEllipsize(TextUtils.TruncateAt.END);row.addView(room,new LinearLayout.LayoutParams(GuestMessageCard.dp(c,40),-2));
   TextView name=text(c,data[1],14,false);name.setSingleLine(true);name.setEllipsize(TextUtils.TruncateAt.END);name.setContentDescription(data[1]);LinearLayout.LayoutParams np=new LinearLayout.LayoutParams(0,-2,1);np.setMargins(GuestMessageCard.dp(c,6),0,GuestMessageCard.dp(c,8),0);row.addView(name,np);
   row.addView(new GuestMessageCard.ChannelIcon(c,data[2]),new LinearLayout.LayoutParams(GuestMessageCard.dp(c,22),GuestMessageCard.dp(c,22)));box.addView(row,new LinearLayout.LayoutParams(-1,-2));
  }
  if(!after.isEmpty()){TextView t=text(c,after,13,false);t.setPadding(0,pad,0,0);box.addView(t,new LinearLayout.LayoutParams(-1,-2));}
  return box;
 }
}
