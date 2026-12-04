package com.oneminute.guesthousemanager;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class GuesthouseMessagingService extends FirebaseMessagingService {
    private static String notificationBody(RemoteMessage remote,String body){
        try{org.json.JSONObject c=new org.json.JSONObject(remote.getData().getOrDefault("guestContext","{}"));String status=c.optString("ai_status");return body+(status.equals("completed")?"\n자동답변 완료":status.equals("unavailable")?"\n자동답변 불가":"");}catch(Exception e){return body;}
    }
    private static final String MESSAGE_CHANNEL_ID = "property_messages_strong_v5";
    private static final String NORMAL_MESSAGE_CHANNEL_ID = "property_messages_normal_popup_v3";
    static final String WEAK_MESSAGE_CHANNEL_ID = "property_messages_weak_status_v4";
    static final long[] MESSAGE_VIBRATION = {0, 220, 100, 260};
    private static final String NORMAL_MESSAGE_PREFIX = "[[OMG_NORMAL_MESSAGE]]";
    @Override
    public void onNewToken(String token) {
        NativePushRegistration.tokenChanged(this);
        String baseTopic = getSharedPreferences("omg_push", MODE_PRIVATE)
                .getString("base_topic", "");
        String memberTopic = getSharedPreferences("omg_push", MODE_PRIVATE)
                .getString("member_topic", "");
        if (!baseTopic.isEmpty()) FirebaseMessaging.getInstance().subscribeToTopic(baseTopic);
        if (!memberTopic.isEmpty()) FirebaseMessaging.getInstance().subscribeToTopic(memberTopic);
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        String sessionRole = getSharedPreferences("omg_push", MODE_PRIVATE).getString("role", "");
        if (!"staff".equals(sessionRole) && !"owner".equals(sessionRole)) return;
        String recipient = message.getData().get("recipientKey");
        String member = getSharedPreferences("omg_push", MODE_PRIVATE).getString("member_id", "");
        String expected = ("owner".equals(sessionRole) ? "owner:" : "employee:") + member;
        if (recipient != null && !recipient.equals(expected)) return;
        boolean guestChat = "guest_chat".equals(message.getData().get("messageType"));
        if (guestChat) {
            if (!GuestChatAlerts.accept(this, message.getData())) return;
            GuestChatAlerts.remember(this, message.getData().get("alertId"), message.getData().get("roomId"));
        }
        String mode = message.getData().get("mode");
        String dedupeId = mode + ":" + message.getData().get("alertId");
        android.content.SharedPreferences receipts = getSharedPreferences("omg_push_received", MODE_PRIVATE);
        synchronized (GuesthouseMessagingService.class) {
            if (receipts.contains(dedupeId)) return;
            android.content.SharedPreferences.Editor edit = receipts.edit();
            for (String key : receipts.getAll().keySet()) if (System.currentTimeMillis() - receipts.getLong(key, 0) > 86400000L) edit.remove(key);
            edit.putLong(dedupeId, System.currentTimeMillis()).commit();
        }
        if (!"stop".equals(mode)) NativeMessageBadge.received(this, message.getData().get("alertId"));
        String body = message.getData().get("message");
        String priority = message.getData().get("priority");
        boolean urgent = "urgent".equals(mode) || "urgent".equals(priority);
        if ("weak".equals(mode)) {
            showWeakNotification(message);
            return;
        }
        if ("normal".equals(mode)) {
            showNormalNotification(message);
            return;
        }
        if ("strong".equals(mode) || (!urgent && ("message".equals(mode)
                || (body != null && body.startsWith(NORMAL_MESSAGE_PREFIX))))) {
            showMessageNotification(message);
            return;
        }
        String activeRole = getSharedPreferences("omg_push", MODE_PRIVATE)
                .getString("role", "");
        if (!"staff".equals(activeRole) && !guestChat && recipient == null) {
            // Owners may receive ordinary member messages, but employee-only
            // emergency alarms must never wake or ring an owner session.
            stopService(new Intent(this, EmergencyAlarmService.class));
            return;
        }
        Intent service = new Intent(this, EmergencyAlarmService.class);
        if ("stop".equals(mode)) {
            service.setAction(EmergencyAlarmService.ACTION_STOP);
        } else {
            service.setAction(EmergencyAlarmService.ACTION_START);
            service.putExtra("alertId", message.getData().get("alertId"));
            service.putExtra("message", message.getData().get("message"));
            service.putExtra("mode", mode == null ? "urgent" : mode);
            service.putExtra("senderLabel", message.getData().get("senderLabel"));
            service.putExtra("guestContext", message.getData().get("guestContext"));
            service.putExtra("notificationAt",String.valueOf(message.getSentTime()));
            service.putExtra("guestNotification",NativeMessageBadge.guest(message.getData()));
            service.putExtra("botNotification",NativeMessageBadge.bot(message.getData().get("route")));
        }
        try { ContextCompat.startForegroundService(this, service); }
        catch (RuntimeException error) { showMessageNotification(message); }
    }

    // Android channel behavior is immutable: migrate the old defaults once while
    // retaining any existing system-channel sound, vibration and importance choices.
    static NotificationChannel ensureWeakChannel(android.content.Context context) {
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        NotificationChannel existing=manager.getNotificationChannel(WEAK_MESSAGE_CHANNEL_ID);
        if(existing!=null)return existing;
        NotificationChannel old=manager.getNotificationChannel("property_messages_weak_status_v3");
        NotificationChannel channel=weakChannelDefaults(WEAK_MESSAGE_CHANNEL_ID,old);
        manager.createNotificationChannel(channel);
        return manager.getNotificationChannel(WEAK_MESSAGE_CHANNEL_ID);
    }

    static NotificationChannel weakChannelDefaults(String id,NotificationChannel old) {
        NotificationChannel channel=new NotificationChannel(id,
                "메세지 알림 (약함)",old==null?NotificationManager.IMPORTANCE_DEFAULT:old.getImportance());
        channel.setDescription("휴대폰 소리·진동 설정을 따르며 상단 알림줄에만 표시합니다.");
        channel.setVibrationPattern(old!=null&&old.getVibrationPattern()!=null?old.getVibrationPattern():MESSAGE_VIBRATION);
        channel.enableVibration(old==null||old.shouldVibrate());
        channel.setShowBadge(old==null||old.canShowBadge());
        channel.setSound(old==null?RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION):old.getSound(),
                old!=null&&old.getAudioAttributes()!=null?old.getAudioAttributes():new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        return channel;
    }

    private void showWeakNotification(RemoteMessage remote) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        ensureWeakChannel(this);
        String id = remote.getData().get("alertId");
        String sender = remote.getData().get("senderLabel");
        String messageType = remote.getData().get("messageType");
        String body = remote.getData().get("message");
        if (body == null || body.trim().isEmpty()) body = "채팅방을 확인해주세요.";
        if (sender == null || sender.trim().isEmpty()) sender = "새 메세지";
        int notificationId = NativeMessageBadge.id(NativeMessageBadge.guest(remote.getData()));
        String messageUrl = NativeMessageBadge.url(NativeMessageBadge.guest(remote.getData()),NativeMessageBadge.bot(remote.getData().get("route")));
        Intent open = new Intent(this, AttendanceActivity.class)
                .setData(Uri.parse(messageUrl))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(this, notificationId, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        ReminderPopup reminder=ReminderPopup.parse(body,sender);
        Notification notification = new NotificationCompat.Builder(this, WEAK_MESSAGE_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_oms_notification).setNumber(NativeMessageBadge.currentCount(this,NativeMessageBadge.guest(remote.getData())))
                .setColor(Color.rgb(36, 103, 189))
                .setContentTitle(reminder!=null?reminder.heading+" "+reminder.timing:isApproval(messageType) ? "결재 요청"
                        : "guest_chat".equals(messageType) ? "현장 게스트 메세지" : "새 메세지 도착")
                .setContentText(reminder!=null?reminder.title:sender + " · " + body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(reminder!=null?reminder.title+(reminder.dateLine.isEmpty()?"":"\n"+reminder.dateLine):notificationBody(remote,body)))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)

                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(content)
                .build();
        notification=NativeMessageBadge.postAlert(this,notification,NativeMessageBadge.guest(remote.getData()),NativeMessageBadge.bot(remote.getData().get("route")));
    }

    private void showNormalNotification(RemoteMessage remote) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(NORMAL_MESSAGE_CHANNEL_ID,
                    "메세지 알림 (일반)", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("휴대폰의 소리·진동 설정을 따르는 화면 팝업 알림");
            channel.enableVibration(true);
            channel.setVibrationPattern(MESSAGE_VIBRATION);
            channel.setShowBadge(true);
            channel.setSound(sound, new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            manager.createNotificationChannel(channel);
        }
        String id = remote.getData().get("alertId");
        String sender = remote.getData().get("senderLabel");
        String messageType = remote.getData().get("messageType");
        String body = remote.getData().get("message");
        if (body == null || body.trim().isEmpty()) body = "채팅방을 확인해주세요.";
        if (sender == null || sender.trim().isEmpty()) sender = "새 메세지";
        boolean continuation="work_confirmation".equals(messageType);
        int notificationId = continuation?WorkConfirmationActivity.NOTIFICATION_ID:NativeMessageBadge.id(NativeMessageBadge.guest(remote.getData()));
        Intent screen = new Intent(this, continuation?WorkConfirmationActivity.class:MessageAlertActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("alertId", id).putExtra("senderLabel", sender).putExtra("message", body)
                .putExtra("messageType", messageType).putExtra("notificationId", notificationId);
        screen.putExtra("notificationAt",String.valueOf(remote.getSentTime()));
        screen.putExtra("propertyName",remote.getData().get("propertyName")).putExtra("priority",remote.getData().get("priority"));
        screen.putExtra("guestContext",remote.getData().get("guestContext")).putExtra("messageRoute",remote.getData().get("route"));
        NativeMessagePopupQueue.offer(this,screen);
        PendingIntent fullScreen = PendingIntent.getActivity(this, notificationId, screen,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String messageUrl = NativeMessageBadge.url(NativeMessageBadge.guest(remote.getData()),NativeMessageBadge.bot(remote.getData().get("route")));
        Intent open = new Intent(this, AttendanceActivity.class).setData(Uri.parse(messageUrl))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(this, notificationId, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        ReminderPopup reminder=ReminderPopup.parse(body,sender);
        Notification notification = new NotificationCompat.Builder(this, NORMAL_MESSAGE_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_oms_notification).setNumber(continuation?0:NativeMessageBadge.currentCount(this,NativeMessageBadge.guest(remote.getData()))).setColor(Color.rgb(36, 103, 189))
                .setContentTitle(reminder!=null?reminder.heading+" "+reminder.timing:continuation?"근무 12시간 초과 알림":isApproval(messageType) ? "결재 요청"
                        : "guest_chat".equals(messageType) ? "현장 게스트 메세지" : "새 메세지 도착")
                .setContentText(reminder!=null?reminder.title:sender + " · " + body).setStyle(new NotificationCompat.BigTextStyle().bigText(reminder!=null?reminder.title+(reminder.dateLine.isEmpty()?"":"\n"+reminder.dateLine):notificationBody(remote,body)))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true).setFullScreenIntent(fullScreen, true).setContentIntent(continuation?fullScreen:content).build();
        if(continuation)manager.notify(notificationId,notification);else notification=NativeMessageBadge.postAlert(this,notification,NativeMessageBadge.guest(remote.getData()),NativeMessageBadge.bot(remote.getData().get("route")));
        Handler handler = new Handler(Looper.getMainLooper());
        Runnable showScreen = () -> { try { startActivity(screen); } catch (Exception ignored) {} };
        handler.post(showScreen);handler.postDelayed(showScreen, 350L);
    }

    private void showMessageNotification(RemoteMessage remote) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(MESSAGE_CHANNEL_ID,
                    "메세지 알림 (강함)", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("사장님과 직원이 주고받는 새 메세지 알림");
            channel.enableVibration(true);
            channel.setVibrationPattern(MESSAGE_VIBRATION);
            channel.setShowBadge(true);
            channel.setSound(null, new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(channel);
        }

        String alertId = remote.getData().get("alertId");
        String sender = remote.getData().get("senderLabel");
        String messageType = remote.getData().get("messageType");
        String body = remote.getData().get("message");
        if (body != null && body.startsWith(NORMAL_MESSAGE_PREFIX))
            body = body.substring(NORMAL_MESSAGE_PREFIX.length());
        if (sender == null || sender.trim().isEmpty()) sender = "새 메세지";
        if (body == null || body.trim().isEmpty()) body = "메세지 메뉴에서 확인해주세요.";

        int requestCode = NativeMessageBadge.id(NativeMessageBadge.guest(remote.getData()));
        Intent screen = new Intent(this, MessageAlertActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("alertId", alertId)
                .putExtra("senderLabel", sender)
                .putExtra("message", body)
                .putExtra("messageType", messageType)
                .putExtra("notificationId", requestCode);
        screen.putExtra("notificationAt",String.valueOf(remote.getSentTime()));
        screen.putExtra("propertyName",remote.getData().get("propertyName")).putExtra("priority",remote.getData().get("priority"));
        screen.putExtra("guestContext",remote.getData().get("guestContext")).putExtra("messageRoute",remote.getData().get("route"));
        NativeMessagePopupQueue.offer(this,screen);
        PendingIntent fullScreen = PendingIntent.getActivity(this, requestCode, screen,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String messageUrl = NativeMessageBadge.url(NativeMessageBadge.guest(remote.getData()),NativeMessageBadge.bot(remote.getData().get("route")));
        Intent open = new Intent(this, AttendanceActivity.class)
                .setData(Uri.parse(messageUrl))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(this, requestCode, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        ReminderPopup reminder=ReminderPopup.parse(body,sender);
        Notification notification = new NotificationCompat.Builder(this, MESSAGE_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_oms_notification).setNumber(NativeMessageBadge.currentCount(this,NativeMessageBadge.guest(remote.getData())))
                .setColor(Color.rgb(36, 103, 189))
                .setContentTitle(reminder!=null?reminder.heading+" "+reminder.timing:isApproval(messageType) ? "결재 요청" : "새 메세지 도착")
                .setContentText(reminder!=null?reminder.title:sender + " · " + body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(reminder!=null?reminder.title+(reminder.dateLine.isEmpty()?"":"\n"+reminder.dateLine):notificationBody(remote,body)))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setSound(null)
                .setVibrate(new long[]{0, 220, 100, 260})
                .setAutoCancel(true)
                .setFullScreenIntent(fullScreen, true)
                .setContentIntent(content)
                .build();
        notification=NativeMessageBadge.postAlert(this,notification,NativeMessageBadge.guest(remote.getData()),NativeMessageBadge.bot(remote.getData().get("route")));
        if (!getSharedPreferences("omg_urgent_volume", MODE_PRIVATE).contains("original")) {
            try { ContextCompat.startForegroundService(this, new Intent(this, MessageSoundService.class)
                    .putExtra("notificationId", requestCode).putExtra("notification", notification)); }
            catch (RuntimeException ignored) {
                android.media.Ringtone tone = RingtoneManager.getRingtone(this, sound);
                if (tone != null) { tone.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()); tone.play(); }
            }
        }

        // A full-screen notification wakes the lock screen. Direct launches also
        // guarantee the same dog popup while the phone is already unlocked.
        Handler handler = new Handler(Looper.getMainLooper());
        Runnable showScreen = () -> {
            try { startActivity(screen); } catch (Exception ignored) {}
        };
        handler.post(showScreen);
        handler.postDelayed(showScreen, 350L);

        Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (!getSharedPreferences("omg_urgent_volume", MODE_PRIVATE).contains("original") && vibrator != null && vibrator.hasVibrator() && Build.VERSION.SDK_INT >= 26)
            vibrator.vibrate(VibrationEffect.createWaveform(new long[]{0, 220, 100, 260}, -1), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
    }

    private boolean isApproval(String messageType) {
        return "attendance_approval".equals(messageType)
                || "property_share_approval".equals(messageType);
    }
}
