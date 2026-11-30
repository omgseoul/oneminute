begin;
-- Only a previously verified deletion may substitute for the missing provider
-- row. This snapshot authorizes cleanup, never issuance or a Beds24 write.
create function omg_private.iot_deleted_booking(prop uuid,bid bigint,provider bigint)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',b.id,'propertyId',c.beds_property_id,'status','cancelled',
  'arrival',b.arrival,'departure',b.departure,'roomId',b.data->'roomId','unitId',b.data->'unitId',
  'firstName',b.data->'firstName','lastName',b.data->'lastName','apiSource',b.data->'apiSource',
  'infoItems','[]'::jsonb,'oms_deleted',true)
 from omg_private.online_bookings b join omg_private.online_connections c on c.property_id=b.property_id
 where b.property_id=prop and b.id=bid and c.beds_property_id=provider
  and b.data->>'propertyId'=provider::text and b.status='cancelled' and b.data->>'status'='cancelled'
  and b.data->'oms_reconciliation'->>'reason'='direct_deleted'
  and b.arrival is not null and b.departure is not null
$$;
revoke all on function omg_private.iot_deleted_booking(uuid,bigint,bigint) from public,anon,authenticated;

do $patch$ declare f text;needle text;begin
 f:=pg_get_functiondef('omg_private.iot_internal(text,uuid,jsonb)'::regprocedure);
 needle:=$n$elsif p_action in('checkpoint','gate','finish','observe') then$n$;
 if strpos(f,needle)=0 then raise exception 'Missing leased IOT operations';end if;
 f:=replace(f,needle,$n$elsif p_action in('checkpoint','gate','finish','observe','deleted_booking') then$n$);
 needle:=$n$  if p_action='observe' then$n$;
 if strpos(f,needle)=0 then raise exception 'Missing IOT observation hook';end if;
 f:=replace(f,needle,$n$  if p_action='deleted_booking' then
   if j.booking_id is distinct from (p_data->>'booking_id')::bigint then raise exception '예약번호가 변경되었습니다.';end if;
   return omg_private.iot_deleted_booking(p_property,j.booking_id,(p_data->>'beds_property_id')::bigint);
  elsif p_action='gate' and p_data ? 'deleted_provider' then
   if omg_private.iot_deleted_booking(p_property,j.booking_id,(p_data->>'deleted_provider')::bigint) is null then raise exception '삭제 예약 상태가 변경되어 정리를 중지합니다.';end if;
  elsif p_action='observe' then$n$);
 execute f;
end$patch$;
commit;
