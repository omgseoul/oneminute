package com.oneminute.guesthousemanager;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** Presentation only: never alters the stored message or its routing. */
final class PopupNotice {
 final String title,body;
 private PopupNotice(String title,String body){this.title=title;this.body=body;}
 static PopupNotice parse(String raw){
  if(raw==null||raw.trim().isEmpty())return null;
  String[] lines=raw.replace("\\n","\n").split("\n");
  String heading=lines[0].trim(),title;
  if(heading.equals("[IOT 도어락 비밀번호 등록 완료]"))title="도어락 비밀번호 등록 완료";
  else if(heading.equals("[IOT 도어락 사용 종료]"))title="도어락 비밀번호 사용 종료";
  else if(heading.equals("[IOT 도어락 처리 실패]"))title="도어락 처리 실패";
  else return null;
  String booked="예약일: 미확인";boolean stay=false;
  for(String line:lines)if(line.trim().startsWith("예약일: "))booked=line.trim();
  StringBuilder body=new StringBuilder();
  for(int n=1;n<lines.length;n++){
   String line=lines[n].trim();
   if(line.isEmpty()||line.startsWith("예약일: ")||line.startsWith("예약 #")||line.startsWith("사이트 예약번호:")||line.startsWith("Beds24 예약번호:")||line.startsWith("예약사이트 번호")||line.startsWith("OMS가 생성한 비밀번호를"))continue;
   if(line.startsWith("게스트: "))line=line.substring(5);
   if(line.startsWith("숙박: "))line="숙박기간: "+line.substring(4).replaceAll("\\b\\d{4}-(\\d{2})-(\\d{2})\\b","$1.$2");
   if(body.length()>0)body.append("\n");body.append(line);
   if(line.startsWith("숙박기간: ")){body.append("\n").append(booked);stay=true;}
  }
  if(!stay)body.append("\n").append(booked);
  return new PopupNotice(title,body.toString());
 }
 static String time(String value){return time(value,ZoneId.systemDefault());}
 static String time(String value,ZoneId zone){
  if(value==null||value.trim().isEmpty()||value.equals("0"))return "알림 시간 정보 없음";
  try{Instant at=value.matches("[0-9]+")?Instant.ofEpochMilli(Long.parseLong(value)):Instant.parse(value);
   return DateTimeFormatter.ofPattern("M.d a h:mm",Locale.KOREAN).withZone(zone).format(at);
  }catch(Exception e){return "알림 시간 정보 없음";}
 }
}
