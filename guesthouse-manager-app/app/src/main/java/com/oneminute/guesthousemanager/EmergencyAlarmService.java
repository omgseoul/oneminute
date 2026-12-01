package com.oneminute.guesthousemanager;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.content.SharedPreferences;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import java.util.Locale;

public class EmergencyAlarmService extends Service {
    public static final String ACTION_START = "com.oneminute.guesthousemanager.START_URGENT_ALERT";
    public static final String ACTION_STOP = "com.oneminute.guesthousemanager.STOP_URGENT_ALERT";
    public static final String ACTION_SCREEN_CLOSE = "com.oneminute.guesthousemanager.URGENT_SCREEN_CLOSE";

    private static final String CHANNEL_ID = "urgent_alerts_countdown_v7_badge";
    private int notificationId = NativeMessageBadge.ID;
    private boolean guestNotification,botNotification;
    private static final long COUNTDOWN_MS = 60_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer alarmPlayer;
    private MediaPlayer fallbackTonePlayer;
    private TextToSpeech speech;
    private int audioGeneration;
    private boolean introFinished;
    private Runnable speechWatchdog;
    private Vibrator vibrator;
    private PowerManager.WakeLock wakeLock;
    private UrgentOverlayController overlayController;
    private Runnable startPersistentAlarm;
    private String alertId;
    private String message;
    private String mode;
    private String senderLabel;
    private String guestContext;
    private String notificationAt;
    private long deadlineEpochMs;

    @Override
    public void onCreate() {
        super.onCreate();
        vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        overlayController = new UrgentOverlayController(this);
        createNotificationChannel();
    }

    private void createNotificationChannel() {
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "긴급 메세지", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("잠금화면을 깨우고 확인할 때까지 표시되는 긴급 알림");
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 650, 180, 650});
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(true);
        channel.setBypassDnd(true);
        channel.setSound(null, null);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(intent.getAction())) {
            stopAlert(true);
            return START_NOT_STICKY;
        }

        stopOutputs();
        if (startPersistentAlarm != null) handler.removeCallbacks(startPersistentAlarm);

        guestNotification=intent.getBooleanExtra("guestNotification",false);
        botNotification=intent.getBooleanExtra("botNotification",false);
        notificationId=NativeMessageBadge.id(guestNotification);
        alertId = intent.getStringExtra("alertId");
        message = intent.getStringExtra("message");
        mode = intent.getStringExtra("mode");
        senderLabel = intent.getStringExtra("senderLabel");
        guestContext = intent.getStringExtra("guestContext");
        notificationAt = intent.getStringExtra("notificationAt");
        if (senderLabel == null || senderLabel.trim().isEmpty()) senderLabel = "사장님";
        if (message == null || message.trim().isEmpty()) message = "사장님이 보낸 메시지입니다.";
        if (!"test".equals(mode)) mode = "urgent";
        deadlineEpochMs = System.currentTimeMillis() + COUNTDOWN_MS;

        Intent screen = buildScreenIntent();
        PendingIntent fullScreen = PendingIntent.getActivity(
                this, requestCode("screen"), screen,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent acknowledge = buildAcknowledgePendingIntent();

        startForeground(notificationId, buildNotification(fullScreen, acknowledge, false));
        acquireWakeLock();
        if ("urgent".equals(mode)) maximizeAlarmVolume();
        playFirstStage();

        // On current Android versions, a background activity launch is often
        // blocked while another app is open. The system overlay is the reliable
        // unlocked-screen path; the full-screen notification remains the
        // lock-screen path.
        boolean overlayShown = overlayController.show(
                alertId, message, mode, senderLabel, deadlineEpochMs, guestContext, notificationAt);

        // Full-screen intent wakes the lock screen. Direct launch also displays the
        // same dog countdown immediately while the employee is already in the app.
        Runnable showScreen = () -> {
            try {
                startActivity(screen);
            } catch (Exception ignored) {
                // The full-screen notification remains as fallback.
            }
        };
        if (!overlayShown) handler.post(showScreen);
        // Some Android builds only allow the activity launch after the foreground
        // service has become visible. Retry once without changing the deadline.
        if (!overlayShown) handler.postDelayed(showScreen, 350L);

        if ("urgent".equals(mode)) {
            startPersistentAlarm = () -> {
                playPersistentAlarm();
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) manager.notify(notificationId,
                        buildNotification(fullScreen, acknowledge, true));
            };
            handler.postDelayed(startPersistentAlarm, COUNTDOWN_MS);
        }
        return START_STICKY;
    }

    private Intent buildScreenIntent() {
        return new Intent(this, UrgentAlertActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("alertId", alertId)
                .putExtra("message", message)
                .putExtra("mode", mode)
                .putExtra("senderLabel", senderLabel)
                .putExtra("notificationAt", notificationAt)
                .putExtra("guestContext", guestContext)
                .putExtra("deadlineEpochMs", deadlineEpochMs);
    }

    private PendingIntent buildAcknowledgePendingIntent() {
        Intent acknowledge = new Intent(this, AcknowledgeReceiver.class)
                .putExtra("alertId", alertId);
        return PendingIntent.getBroadcast(this, requestCode("ack"), acknowledge,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private int requestCode(String suffix) {
        return ((alertId == null ? "urgent" : alertId) + suffix).hashCode();
    }

    private String senderIntro() {
        if (GuestChatAlerts.room(this,alertId)!=null) return "현장 게스트에게 새 메시지가 왔습니다";
        return "사장님".equals(senderLabel)
                ? "사장님이 보낸 메세지입니다"
                : senderLabel + "님이 보낸 메세지입니다";
    }

    private Notification buildNotification(PendingIntent fullScreen,
                                           PendingIntent acknowledge,
                                           boolean ringing) {
        boolean test = "test".equals(mode);
        String title = test ? "긴급알림 테스트" :
                (ringing ? "미확인 긴급 메세지" : senderIntro());
        String content = ringing ? "확인할 때까지 긴급 알람이 계속 울립니다." : message;
        Notification notification=new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_oms_notification).setNumber(NativeMessageBadge.currentCount(this,guestNotification))
                .setColor(Color.rgb(217, 54, 62))
                .setContentTitle(title)
                .setContentText(content)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(content))
                .setOngoing(!test)
                .setAutoCancel(test)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setFullScreenIntent(fullScreen, true)
                .setContentIntent(fullScreen)
                .addAction(0, "확인했습니다", acknowledge)
                .build();
        return NativeMessageBadge.decorate(this,notification,guestNotification,botNotification);
    }

    private void acquireWakeLock() {
        PowerManager manager = (PowerManager) getSystemService(POWER_SERVICE);
        if (manager == null) return;
        releaseWakeLock();
        wakeLock = manager.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK, "guesthouse-manager:urgent-countdown");
        wakeLock.acquire(2 * 60_000L);
    }

    private void playFirstStage() {
        if (vibrator != null && vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(
                    new long[]{0, 650, 180, 650}, -1), alarmAudioAttributes(AudioAttributes.CONTENT_TYPE_SONIFICATION));
        }
        // !!테스트는 조용한 장소에서 동작 여부만 확인하는 모드다.
        // 진동과 동일한 강아지 카운터 화면만 표시하고 어떤 소리도 내지 않는다.
        if ("test".equals(mode)) return;

        final int generation = audioGeneration;
        introFinished = false;
        speechWatchdog = () -> failIntro(generation, "tts_start_timeout");
        handler.postDelayed(speechWatchdog, 8_000L);
        try {
            // Always enqueue initialization handling: some engines invoke onInit
            // before the constructor has returned and assigned the speech field.
            speech = new TextToSpeech(this,
                    status -> handler.post(() -> onSpeechReady(generation, status)));
        } catch (RuntimeException error) {
            failIntro(generation, "tts_init_exception");
        }
    }

    private void onSpeechReady(int generation, int status) {
        if (generation != audioGeneration || introFinished) return;
        if (status != TextToSpeech.SUCCESS || speech == null) {
            failIntro(generation, "tts_init_failed");
            return;
        }
        try {
            if (speech.setLanguage(Locale.KOREAN) < 0) {
                failIntro(generation, "korean_voice_unavailable");
                return;
            }
            speech.setAudioAttributes(alarmAudioAttributes(AudioAttributes.CONTENT_TYPE_SPEECH));
            speech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String utteranceId) {
                    handler.post(() -> {
                        if (generation == audioGeneration && !introFinished) cancelSpeechWatchdog();
                    });
                }
                @Override public void onDone(String utteranceId) {
                    handler.post(() -> {
                        if (generation != audioGeneration || introFinished) return;
                        introFinished = true;
                        cancelSpeechWatchdog();
                        releaseSpeech();
                    });
                }
                @Override public void onError(String utteranceId) {
                    handler.post(() -> failIntro(generation, "tts_playback_failed"));
                }
                @Override public void onError(String utteranceId, int errorCode) {
                    onError(utteranceId);
                }
            });
            Bundle parameters = new Bundle();
            parameters.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
            if (speech.speak(senderIntro() + ".", TextToSpeech.QUEUE_FLUSH,
                    parameters, "owner_message_intro_" + generation) == TextToSpeech.ERROR) {
                failIntro(generation, "tts_request_failed");
            }
        } catch (RuntimeException error) {
            failIntro(generation, "tts_setup_failed");
        }
    }

    private void failIntro(int generation, String reason) {
        if (generation != audioGeneration || introFinished) return;
        introFinished = true;
        cancelSpeechWatchdog();
        releaseSpeech();
        Log.w("UrgentAudio", reason); // No sender, message, or credential in logs.
        playFallbackNotificationTone();
    }

    private void cancelSpeechWatchdog() {
        if (speechWatchdog != null) handler.removeCallbacks(speechWatchdog);
        speechWatchdog = null;
    }

    private void releaseSpeech() {
        TextToSpeech previous = speech;
        speech = null;
        if (previous != null) {
            try { previous.stop(); previous.shutdown(); } catch (RuntimeException ignored) {}
        }
    }

    private AudioAttributes alarmAudioAttributes(int contentType) {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(contentType).build();
    }

    private MediaPlayer createAlarmPlayer(Uri tone) {
        if (tone == null) return null;
        MediaPlayer player = new MediaPlayer();
        try {
            // Set the alarm stream BEFORE preparing. MediaPlayer.create(context, uri)
            // otherwise uses media volume, which may be muted independently.
            player.setAudioAttributes(alarmAudioAttributes(AudioAttributes.CONTENT_TYPE_SONIFICATION));
            player.setDataSource(this, tone);
            player.prepare();
            return player;
        } catch (Exception error) {
            player.release();
            Log.w("UrgentAudio", "alarm_tone_unavailable");
            return null;
        }
    }

    private void playFallbackNotificationTone() {
        Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (tone == null) tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        fallbackTonePlayer = createAlarmPlayer(tone);
        if (fallbackTonePlayer != null) {
            fallbackTonePlayer.setOnCompletionListener(player -> {
                player.release();
                if (fallbackTonePlayer == player) fallbackTonePlayer = null;
            });
            fallbackTonePlayer.setOnErrorListener((player, what, extra) -> {
                player.release();
                if (fallbackTonePlayer == player) fallbackTonePlayer = null;
                return true;
            });
            fallbackTonePlayer.start();
        }
    }

    private void playPersistentAlarm() {
        stopOutputs();
        Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        alarmPlayer = createAlarmPlayer(tone);
        if (alarmPlayer != null) {
            alarmPlayer.setLooping(true);
            alarmPlayer.start();
        }
        if (vibrator != null && vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(
                    new long[]{0, 1000, 500, 1000, 500}, 0), alarmAudioAttributes(AudioAttributes.CONTENT_TYPE_SONIFICATION));
        }
    }

    private void stopAlert(boolean closeScreen) {
        if (startPersistentAlarm != null) handler.removeCallbacks(startPersistentAlarm);
        stopOutputs();
        restoreAlarmVolume();
        releaseWakeLock();
        if (overlayController != null) overlayController.dismiss();
        stopForeground(true);
        if (closeScreen) {
            sendBroadcast(new Intent(ACTION_SCREEN_CLOSE).setPackage(getPackageName()));
        }
        stopSelf();
    }

    private void stopOutputs() {
        audioGeneration++;
        introFinished = true;
        cancelSpeechWatchdog();
        if (alarmPlayer != null) {
            try { alarmPlayer.stop(); } catch (Exception ignored) {}
            alarmPlayer.release();
            alarmPlayer = null;
        }
        if (fallbackTonePlayer != null) {
            try { fallbackTonePlayer.stop(); } catch (Exception ignored) {}
            fallbackTonePlayer.release();
            fallbackTonePlayer = null;
        }
        releaseSpeech();
        if (vibrator != null) vibrator.cancel();
    }

    private void maximizeAlarmVolume() {
        getSharedPreferences("omg_urgent_volume", MODE_PRIVATE).edit().putInt("original", 1).apply();
        AlertAudioVolume.acquire(this, true);
    }
    private void restoreAlarmVolume() {
        getSharedPreferences("omg_urgent_volume", MODE_PRIVATE).edit().remove("original").apply();
        AlertAudioVolume.release(this, true);
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
    }

    @Override
    public void onDestroy() {
        if (startPersistentAlarm != null) handler.removeCallbacks(startPersistentAlarm);
        stopOutputs();
        restoreAlarmVolume();
        releaseWakeLock();
        if (overlayController != null) overlayController.dismiss();
        NativeMessageBadge.changed(this);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
