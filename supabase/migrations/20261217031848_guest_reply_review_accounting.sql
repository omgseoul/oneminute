-- Cache writes use the same existing rate as other guest AI jobs.
do $$
declare d text;begin
 d:=pg_get_functiondef('public.guest_reply_review_finish(uuid,jsonb)'::regprocedure);
 d:=replace(d,'ct bigint;good boolean;','ct bigint;wt bigint;good boolean;');
 d:=replace(d,' cost:=least(j.reserved_micro,',' wt:=least(it-ct,greatest(0,coalesce((p_result->>''cache_write_tokens'')::bigint,0)));'||chr(10)||' cost:=least(j.reserved_micro,');
 d:=replace(d,'ceil((it-ct)*0.10+ct*0.01+ot*0.50)','ceil((it-ct-wt)*0.10+ct*0.01+wt*0.125+ot*0.50)');
 execute d;
end$$;
update omg_private.guest_reply_states set reason=case when needs_reply then '추가 회신이 필요합니다.' else '질문에 대한 답변이 완료되었습니다.' end
where review_state='ready' and (reason !~ '[가-힣]' or reason ~ '[ぁ-ヿ一-龯]');
