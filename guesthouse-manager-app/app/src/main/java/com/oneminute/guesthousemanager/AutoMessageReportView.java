package com.oneminute.guesthousemanager;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Compact report, with a separate planned/actual timeline and persistent outer actions. */
final class AutoMessageReportView {
    private static final int NAVY=0xff183153,BLUE=0xff2467bd,PALE=0xfff3f6fb;
    private static int dp(Context c,int n){return PopupHeader.dp(c,n);}
    private static LinearLayout column(Context c){LinearLayout v=new LinearLayout(c);v.setOrientation(LinearLayout.VERTICAL);return v;}
    private static GradientDrawable rounded(Context c,int color){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(c,12));d.setStroke(dp(c,1),0xffe0e7f0);return d;}
    private static void add(LinearLayout parent,View child,int top){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(parent.getContext(),top);parent.addView(child,p);}
    private static TextView text(Context c,String s,boolean bold){TextView t=PopupHeader.text(c,s,12,NAVY,bold);t.setLineSpacing(0,1.12f);return t;}
    private static LinearLayout row(Context c,String label,String value,boolean bold){
        LinearLayout r=new LinearLayout(c);r.setGravity(Gravity.CENTER_VERTICAL);r.setPadding(dp(c,10),dp(c,5),dp(c,10),dp(c,5));
        TextView key=text(c,label,true);key.setTag("report-label-"+label);
        // Fit the longest label at the user's font size, leaving the remaining width for content.
        int labelWidth=(int)Math.ceil(key.getPaint().measureText("채널 예약번호"))+dp(c,2);
        r.addView(key,new LinearLayout.LayoutParams(labelWidth,-2));
        TextView val=text(c,value,bold);val.setTag("report-field-"+label);val.setPadding(dp(c,4),0,0,0);r.addView(val,new LinearLayout.LayoutParams(0,-2,1));return r;
    }
    static View build(Context c,AutoMessageReport report){
        LinearLayout root=column(c);root.setTag("auto-message-report");
        LinearLayout table=column(c);table.setBackground(rounded(c,PALE));
        for(int i=0;i<report.fields.size();i++){
            if(i>0){View line=new View(c);line.setBackgroundColor(0xffe0e7f0);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,dp(c,1));p.setMargins(dp(c,10),0,dp(c,10),0);table.addView(line,p);}
            String[] f=report.fields.get(i);table.addView(row(c,f[0],f[1],false));
        }add(root,table,0);
        LinearLayout timeline=column(c);timeline.setPadding(dp(c,8),dp(c,8),dp(c,8),dp(c,8));timeline.setBackground(rounded(c,PALE));
        timeline.addView(step(c,"예정",report.scheduled,false,false));
        timeline.addView(step(c,report.complete?"발송 완료":"실제 발송",report.complete?report.sent:"완료 미확인",true,report.complete));
        add(root,timeline,8);
        LinearLayout reason=row(c,"사유",report.reason,false);reason.setBackground(rounded(c,PALE));add(root,reason,8);
        LinearLayout result=row(c,"결과",report.result,true);result.setBackground(rounded(c,report.complete?0xffe7f0fc:PALE));add(root,result,8);
        return root;
    }
    private static View step(Context c,String label,String at,boolean last,boolean done){
        LinearLayout row=new LinearLayout(c);row.setGravity(Gravity.CENTER_VERTICAL);row.setMinimumHeight(dp(c,32));
        View track=new View(c){final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas canvas){super.onDraw(canvas);float x=getWidth()/2f,y=getHeight()/2f;paint.setColor(0xff92b6e8);paint.setStrokeWidth(dp(c,2));canvas.drawLine(x,last?0:y,x,last?y:getHeight(),paint);paint.setStyle(Paint.Style.FILL);paint.setColor(done?BLUE:0xff92b6e8);canvas.drawCircle(x,y,dp(c,4),paint);if(!done){paint.setColor(PALE);canvas.drawCircle(x,y,dp(c,2),paint);}}
        };row.addView(track,new LinearLayout.LayoutParams(dp(c,18),dp(c,32)));
        TextView badge=PopupHeader.text(c,label,11,done?0xffffffff:NAVY,true);badge.setGravity(Gravity.CENTER);badge.setPadding(dp(c,2),dp(c,3),dp(c,2),dp(c,3));badge.setBackground(rounded(c,done?BLUE:0xffe0e8f4));row.addView(badge,new LinearLayout.LayoutParams(dp(c,66),-2));
        TextView value=text(c,at,true);value.setPadding(dp(c,10),dp(c,4),0,dp(c,4));value.setTag(last?"report-sent":"report-scheduled");row.addView(value,new LinearLayout.LayoutParams(0,-2,1));return row;
    }
}
