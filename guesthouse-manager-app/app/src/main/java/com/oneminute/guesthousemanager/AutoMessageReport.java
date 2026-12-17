package com.oneminute.guesthousemanager;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Notification snapshot only; never substitutes receipt time for booking or send time. */
final class AutoMessageReport {
    final List<String[]> fields=new ArrayList<>();
    String scheduled="미확인",sent="미확인",reason="",result="";
    boolean complete;
    static AutoMessageReport parse(String raw) {
        String[] lines=(raw==null?"":raw.replace("\\n","\n")).trim().split("\n");
        if(lines.length==0||!lines[0].matches("\\[자동메시지 [^\\]]+\\]"))return null;
        String property="",room="",booking="",reference="",guest="",site="",booked="미확인",arrival="미확인",departure="미확인",message="",retry="";
        AutoMessageReport report=new AutoMessageReport();
        report.complete=lines[0].contains("발송 완료");
        List<String> notes=new ArrayList<>();
        for(int i=1;i<lines.length;i++){
            String s=lines[i].trim();if(s.isEmpty())continue;
            Matcher identity=Pattern.compile("^(.+) · 객실 (.+)$").matcher(s);
            Matcher ids=Pattern.compile("^예약 #([0-9]+)(?: · 채널 예약번호 (.+))?$").matcher(s);
            if(identity.matches()){property=identity.group(1);room=identity.group(2);}
            else if(ids.matches()){booking=ids.group(1);reference=ids.group(2)==null?"":ids.group(2);}
            else if(s.startsWith("예약사이트: "))site=s.substring(7);
            else if(s.startsWith("게스트: "))guest=s.substring(5);
            else if(s.startsWith("예약일: "))booked=s.substring(5);
            else if(s.startsWith("체크인: "))arrival=s.substring(5);
            else if(s.startsWith("체크아웃: "))departure=s.substring(6);
            else if(s.startsWith("메시지: "))message=s.substring(5);
            else if(s.startsWith("재전송: "))retry=s.substring(5);
            else if(s.startsWith("설정된 발송 시점: "))report.scheduled=s.substring(11);
            else if(s.startsWith("발송: "))report.sent=s.substring(4);
            else if(s.startsWith("사유: "))report.reason=s.substring(4);
            else notes.add(s);
        }
        // Unrecognized/legacy abbreviated messages retain their original text presentation.
        if(property.isEmpty()||booking.isEmpty())return null;
        report.fields.add(new String[]{"지점",property});report.fields.add(new String[]{"객실",room});
        report.fields.add(new String[]{"게스트",guest.isEmpty()?"이름 미등록":guest});
        report.fields.add(new String[]{"예약사이트",site.isEmpty()?"미확인":site});
        report.fields.add(new String[]{"PMS예약번호",booking});
        report.fields.add(new String[]{"채널 예약번호",reference.isEmpty()?"미확인":reference});
        report.fields.add(new String[]{"예약일",booked});
        report.fields.add(new String[]{"체크인",arrival});
        report.fields.add(new String[]{"체크아웃",departure});
        report.fields.add(new String[]{"메시지",message.isEmpty()?"미확인":message});
        if(!retry.isEmpty())report.fields.add(new String[]{"재전송",retry});
        if(report.reason.isEmpty()&&!notes.isEmpty())report.reason=notes.remove(0);
        report.result=String.join("\n",notes);
        if(report.result.isEmpty())report.result=report.complete?"발송 완료 · 추가 발송 불필요":"게스트 대화에서 발송 상태를 확인해주세요.";
        else if(report.complete&&(report.result.equals("게스트에게 발송 완료되었습니다. 추가로 보내지 않아도 됩니다.")||report.result.equals("추가로 발송할 필요가 없습니다.")))report.result="발송 완료 · 추가 발송 불필요";
        if(report.reason.isEmpty())report.reason="알림에 사유가 기록되지 않았습니다.";
        return report;
    }
}
