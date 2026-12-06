package com.oneminute.guesthousemanager;

import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.BitmapFactory;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.util.Base64;
import androidx.appcompat.app.AppCompatActivity;

public class MessageAlertActivity extends AppCompatActivity {
    private static final int NAVY = Color.rgb(24, 49, 83);
    private static final int BLUE = Color.rgb(36, 103, 189);
    private int notificationId;
    private String alertId;
    private TextView queueCount;
    private long lastConfirmAt;
    final PopupScreenTimeout popupTimeout = new PopupScreenTimeout(this::expirePopup);

    private void expirePopup() {
        // Dismiss the presentation, never acknowledge unread messages on the server.
        if (NativeMessagePopupQueue.scope(this).equals(getIntent().getStringExtra("popupScope")))
            NativeMessagePopupQueue.dismissPending(this);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        stopService(new Intent(this, MessageSoundService.class));
        finish();
    }
    @Override protected void onResume() { super.onResume(); popupTimeout.resume(); }
    @Override protected void onSaveInstanceState(Bundle state) { popupTimeout.save(state); super.onSaveInstanceState(state); }
    @Override protected void onDestroy() { popupTimeout.stop(); super.onDestroy(); }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        showOverLockScreen();
        NativeMessagePopupQueue.offer(this,getIntent());
        showNext();
        popupTimeout.start(state);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        NativeMessagePopupQueue.offer(this,intent);
        showNext();
    }

    private void showNext() {
        Intent next=NativeMessagePopupQueue.peek(this);
        if(next==null){finish();return;}
        if(!next.getStringExtra("alertId").equals(alertId)) {setIntent(next);buildMessageScreen(next);}
        if(queueCount!=null){int count=NativeMessagePopupQueue.size(this);queueCount.setText(count>=2?count+"건 대기":"");queueCount.setVisibility(count>=2?android.view.View.VISIBLE:android.view.View.GONE);}
    }

    private void showOverLockScreen() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_ALLOW_LOCK_WHILE_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
    }

    private void buildMessageScreen(Intent intent) {
        String sender=intent.getStringExtra("senderLabel"),message=intent.getStringExtra("message"),type=intent.getStringExtra("messageType");
        alertId=intent.getStringExtra("alertId");notificationId=intent.getIntExtra("notificationId",9102);
        if(message==null||message.trim().isEmpty())message="메세지 메뉴에서 확인해주세요.";
        if("announcement".equals(type)||"attendance_warning".equals(type)){openMessages();return;}
        PopupAppearance style=PopupAppearance.of(message,type,sender,intent.getStringExtra("priority"));
        ReminderPopup reminder=ReminderPopup.parse(message,sender);
        BriefingRoster roster=BriefingRoster.parse(message);
        AutoMessageReport autoReport=AutoMessageReport.parse(message);
        GuestMessageCard guest=GuestMessageCard.parse(intent.getStringExtra("guestContext"),message);
        boolean approval="attendance_approval".equals(type)||"property_share_approval".equals(type)||"holiday_approval".equals(type);
        String property=intent.getStringExtra("propertyName");
        if((property==null||property.isEmpty())&&guest!=null) {
            try{property=new org.json.JSONObject(intent.getStringExtra("guestContext")).optString("property","");}catch(Exception ignored){}
        }
        String from=PopupAppearance.sender(sender,property);
        FrameLayout shade=new FrameLayout(this);shade.setBackgroundColor(Color.argb(120,13,25,42));shade.setPadding(dp(22),dp(32),dp(22),dp(32));
        LinearLayout card=new LinearLayout(this);card.setOrientation(LinearLayout.VERTICAL);card.setBackground(rounded(Color.WHITE,24));card.setClipToOutline(true);
        LinearLayout band=PopupHeader.band(this,style,reminder==null?"":reminder.timing);
        queueCount=label("",11,Color.WHITE,false,Gravity.RIGHT);LinearLayout.LayoutParams countParams=new LinearLayout.LayoutParams(-2,-2);countParams.setMargins(dp(8),0,0,0);band.addView(queueCount,countParams);card.addView(band,new LinearLayout.LayoutParams(-1,-2));
        LinearLayout content=new LinearLayout(this);content.setOrientation(LinearLayout.VERTICAL);content.setPadding(dp(14),dp(10),dp(14),dp(12));card.addView(content,new LinearLayout.LayoutParams(-1,-2));
        LinearLayout header=PopupHeader.row(this,style,guest!=null?guest.title():style.title,from,intent.getStringExtra("notificationAt"));
        content.addView(header,new LinearLayout.LayoutParams(-1,-2));
        android.view.View body;
        if(roster!=null)body=roster.view(this);
        else if(guest!=null)body=guest.view(this);
        else if(autoReport!=null)body=AutoMessageReportView.build(this,autoReport);
        else if(reminder!=null){
            LinearLayout details=new LinearLayout(this);details.setOrientation(LinearLayout.VERTICAL);details.setPadding(dp(12),dp(10),dp(12),dp(10));details.setBackground(rounded(Color.rgb(244,247,252),14));
            details.addView(label(reminder.title,18,NAVY,true,Gravity.LEFT));
            if(!reminder.dateLine.isEmpty())details.addView(label(reminder.dateLine,13,Color.rgb(112,128,149),false,Gravity.LEFT));
            TextView hint=label(reminder.guidance,13,PopupHeader.color(style.tone),false,Gravity.LEFT);hint.setPadding(0,dp(6),0,0);details.addView(hint);body=details;
        }else{
            TextView text=label(style.body,14,NAVY,false,Gravity.LEFT);text.setPadding(dp(12),dp(10),dp(12),dp(10));text.setBackground(rounded(Color.rgb(244,247,252),14));body=text;
        }
        ScrollView scroll=new ScrollView(this);scroll.setTag("popup-body-scroll");scroll.setFillViewport(false);scroll.addView(body,new ScrollView.LayoutParams(-1,-2));
        LinearLayout.LayoutParams sp=new LinearLayout.LayoutParams(-1,-2);sp.setMargins(0,dp(10),0,dp(10));content.addView(scroll,sp);
        LinearLayout actions=new LinearLayout(this);actions.setTag("popup-actions");
        Button open=actionButton(reminder!=null?reminder.button:approval?"결재 요청 보기":"메시지 보기",BLUE,Color.WHITE);
        open.setOnClickListener(v->{if(reminder!=null)openReminder(reminder.path);else openMessages();});
        LinearLayout.LayoutParams op=new LinearLayout.LayoutParams(0,dp(44),3);op.setMargins(0,0,dp(8),0);actions.addView(open,op);
        Button close=actionButton("확인",Color.rgb(234,241,250),NAVY);close.setOnClickListener(v->closePopup());actions.addView(close,new LinearLayout.LayoutParams(0,dp(44),1));
        content.addView(actions,new LinearLayout.LayoutParams(-1,dp(44)));
        int width=Math.min(dp(366),getResources().getDisplayMetrics().widthPixels-dp(44)),inner=width-dp(28);
        int exact=android.view.View.MeasureSpec.EXACTLY,unspecified=android.view.View.MeasureSpec.UNSPECIFIED;
        header.measure(android.view.View.MeasureSpec.makeMeasureSpec(inner,exact),android.view.View.MeasureSpec.makeMeasureSpec(0,unspecified));
        band.measure(android.view.View.MeasureSpec.makeMeasureSpec(width,exact),android.view.View.MeasureSpec.makeMeasureSpec(0,unspecified));
        body.measure(android.view.View.MeasureSpec.makeMeasureSpec(inner,exact),android.view.View.MeasureSpec.makeMeasureSpec(0,unspecified));
        int available=getResources().getDisplayMetrics().heightPixels-dp(112)-header.getMeasuredHeight()-band.getMeasuredHeight()-dp(86);
        sp.height=Math.min(body.getMeasuredHeight(),Math.max(dp(64),available));scroll.setLayoutParams(sp);
        shade.addView(card,new FrameLayout.LayoutParams(width,-2,Gravity.CENTER));setContentView(shade);
    }

    private void openReminder(String path){
        confirmCurrent();startActivity(new Intent(this,AttendanceActivity.class).setData(Uri.parse("https://omgworks24.com/"+path)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP));finish();
    }

    private Button actionButton(String text, int background, int foreground) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(text);
        button.setTextSize(14);
        button.setMinHeight(0);button.setMinimumHeight(0);button.setMinWidth(0);button.setMinimumWidth(0);button.setPadding(dp(4),0,dp(4),0);
        button.setTextColor(foreground);
        button.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        button.setBackground(rounded(background, 16));
        return button;
    }

    private TextView label(String text, int sizeSp, int color, boolean bold, int gravity) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(sizeSp);
        view.setTextColor(color);
        view.setGravity(gravity);
        view.setLineSpacing(0, 1.15f);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private GradientDrawable rounded(int color, int radiusDp) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(radiusDp));
        return background;
    }

    private GradientDrawable oval(int color) {
        GradientDrawable background = new GradientDrawable();
        background.setShape(GradientDrawable.OVAL);
        background.setColor(color);
        return background;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void cancelNotification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(notificationId);
    }

    private void closePopup() {
        long now=android.os.SystemClock.elapsedRealtime();
        if(now-lastConfirmAt<200)return;lastConfirmAt=now;
        confirmCurrent();
        showNext();
    }

    private void confirmCurrent() {
        String type=getIntent().getStringExtra("messageType");
        if(!"announcement".equals(type)&&!"attendance_warning".equals(type))SupabaseMessageReceipt.acknowledge(this,alertId);
        NativeMessagePopupQueue.confirm(this,alertId);
        if(NativeMessagePopupQueue.size(this)==0){stopService(new Intent(this,MessageSoundService.class));cancelNotification();}
    }

    private void openMessages() {
        confirmCurrent();
        if (GuestChatAlerts.open(this, alertId)) { finish(); return; }
        String messageUrl = NativeMessageBadge.messageUrl(getIntent().getStringExtra("messageType"),getIntent().getStringExtra("guestContext"),getIntent().getStringExtra("messageRoute"),alertId);
        Intent open = new Intent(this, AttendanceActivity.class)
                .setData(Uri.parse(messageUrl))
                .putExtra("centralNotice", "announcement".equals(getIntent().getStringExtra("messageType")) || "attendance_warning".equals(getIntent().getStringExtra("messageType")))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(open);
        finish();
    }

    @Override
    public void onBackPressed() {
        closePopup();
    }
}
