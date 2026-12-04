package com.oneminute.guesthousemanager;

/** Presentation only. Alert sound, delivery, routing and acknowledgement are unchanged. */
final class PopupAppearance {
    enum Tone { BLUE, RED, GRAY }
    final Tone tone;
    final String category, title, body;
    private PopupAppearance(Tone tone, String category, String title, String body) {
        this.tone=tone; this.category=category; this.title=title; this.body=body;
    }
    static PopupAppearance of(String raw, String type, String sender, String priority) {
        String message=raw==null?"":raw.replace("\\n","\n").trim();
        String first=message.split("\n",2)[0].trim();
        // Briefings remain administrative gray, including bots configured with urgent sound.
        if(first.startsWith("[메시지 브리핑]"))
            return new PopupAppearance(Tone.GRAY,"브리핑","메시지 브리핑",message);
        ReminderPopup reminder=ReminderPopup.parse(message,sender);
        PopupNotice notice=PopupNotice.parse(message);
        boolean approval="attendance_approval".equals(type)||"property_share_approval".equals(type)||"holiday_approval".equals(type);
        boolean auto=first.matches("\\[자동메시지 [^\\]\\n]+\\]");
        boolean failed=auto&&(first.contains("실패")||first.contains("지연")||first.contains("미발송")||first.contains("발송 확인"))
                ||"[IOT 도어락 처리 실패]".equals(first);
        boolean overdue=reminder!=null&&reminder.overdue;
        boolean urgent="urgent".equals(priority);
        Tone tone=failed||overdue||urgent?Tone.RED:notice!=null||approval||auto||"holiday_notice".equals(type)||"work_report".equals(type)?Tone.GRAY:Tone.BLUE;
        String category=overdue?"지연":failed?"확인 필요":urgent?"긴급":approval?"결재 알림":tone==Tone.GRAY?"처리 알림":"일반 메시지";
        String title=reminder!=null?reminder.heading:notice!=null?notice.title:approval?"결재 요청":auto?first.substring(1,first.length()-1):"새 메세지 도착";
        String body=notice!=null?notice.body:auto?message.substring(first.length()).trim():message;
        return new PopupAppearance(tone,category,title,body);
    }
    static String sender(String label,String property) {
        String name=label==null?"":label.trim(),branch=property==null?"":property.trim();
        if(name.isEmpty())name="OMS 알림";
        // Legacy sender suffixes described the category, not the source branch.
        if(!branch.isEmpty()) {
            name=name.replaceFirst(" · (브리핑|도어락|자동메시지)$","");
            if(!name.equals(branch)&&!name.endsWith(" · "+branch))name+=" · "+branch;
        }
        return name;
    }
}
