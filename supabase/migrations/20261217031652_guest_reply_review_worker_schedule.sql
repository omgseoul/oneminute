-- The existing worker used to wake only for QR answer jobs/alerts.
-- Reuse its secret and schedule; message review itself never sends guest messages.
do $$
declare job bigint;cmd text;d text;begin
 select jobid,command into job,cmd from cron.job where jobname='oms-guest-ai-worker';
 if job is null then raise exception 'Guest AI worker schedule is missing';end if;
 if position('guest_reply_states' in cmd)=0 then
  cmd:=regexp_replace(cmd,';[[:space:]]*$','')||' or exists(select 1 from omg_private.guest_reply_states where review_state=''pending'' and next_at<=now()) or exists(select 1 from omg_private.guest_reply_reviews where status=''leased'' and expires_at<now());';
  perform cron.alter_job(job,command:=cmd);
 end if;
 d:=pg_get_functiondef('public.guest_reply_review_claim()'::regprocedure);
 d:=replace(d,'order by q.next_at for update','order by q.updated_at desc,q.next_at for update');execute d;
end$$;
create index guest_reply_pending_recent on omg_private.guest_reply_states(updated_at desc,next_at) where review_state='pending';
