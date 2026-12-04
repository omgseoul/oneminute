package com.oneminute.guesthousemanager;

import android.content.Context;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Shared 52dp avatar and compact sender header for every notification category. */
final class PopupHeader {
    static int dp(Context c,int value){return Math.round(value*c.getResources().getDisplayMetrics().density);}
    static int color(PopupAppearance.Tone tone){return tone==PopupAppearance.Tone.RED?0xffd23c48:tone==PopupAppearance.Tone.GRAY?0xff7d8998:0xff2467bd;}
    static TextView text(Context c,String value,int size,int color,boolean bold){
        TextView t=new TextView(c);t.setText(value);t.setTextSize(size);t.setTextColor(color);
        if(bold)t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);return t;
    }
    static LinearLayout band(Context c,PopupAppearance style,String timing){
        LinearLayout row=new LinearLayout(c);row.setTag("popup-band-"+style.tone.name());row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(c,14),dp(c,5),dp(c,14),dp(c,5));row.setMinimumHeight(dp(c,26));row.setBackgroundColor(color(style.tone));
        row.addView(text(c,style.category,12,Color.WHITE,true),new LinearLayout.LayoutParams(0,-2,1));
        if(timing!=null&&!timing.isEmpty())row.addView(text(c,timing,12,Color.WHITE,false));
        return row;
    }
    static LinearLayout row(Context c,PopupAppearance style,String title,String sender,String at){
        LinearLayout row=new LinearLayout(c);row.setTag("popup-header");row.setGravity(Gravity.CENTER_VERTICAL);
        ImageView avatar=new ImageView(c);avatar.setTag("popup-avatar-"+style.tone.name());avatar.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int resource=style.tone==PopupAppearance.Tone.RED?R.drawable.oms_dog_tired:style.tone==PopupAppearance.Tone.GRAY?R.drawable.oms_dog_office:R.drawable.oms_dog_normal_plain;
        BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;BitmapFactory.decodeResource(c.getResources(),resource,options);
        int target=dp(c,52);options.inSampleSize=1;while(options.outWidth/options.inSampleSize>target*2&&options.outHeight/options.inSampleSize>target*2)options.inSampleSize*=2;
        options.inJustDecodeBounds=false;avatar.setImageBitmap(BitmapFactory.decodeResource(c.getResources(),resource,options));
        GradientDrawable bg=new GradientDrawable();bg.setColor(0xffedf3fb);bg.setCornerRadius(dp(c,10));avatar.setBackground(bg);avatar.setClipToOutline(true);
        avatar.setContentDescription(style.tone==PopupAppearance.Tone.RED?"팔을 내린 피곤한 시바견":style.tone==PopupAppearance.Tone.GRAY?"안경 쓴 회사원 시바견":"손들고 인사하는 시바견");
        row.addView(avatar,new LinearLayout.LayoutParams(target,target));
        LinearLayout copy=new LinearLayout(c);copy.setOrientation(LinearLayout.VERTICAL);LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(0,-2,1);cp.setMargins(dp(c,10),0,0,0);row.addView(copy,cp);
        TextView heading=text(c,title,18,0xff183153,true);heading.setTag("popup-title");copy.addView(heading);
        TextView from=text(c,sender,12,0xff183153,false);from.setTag("popup-sender");from.setPadding(0,dp(c,2),0,0);copy.addView(from);
        copy.addView(text(c,PopupNotice.time(at),11,0xff708095,false));return row;
    }
}
