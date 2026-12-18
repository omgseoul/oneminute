\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema omg_private;
create table public.properties(id uuid primary key);
create table public.owners(id uuid primary key,active boolean not null);
create table public.owner_sessions(property_id uuid,owner_id uuid,login_token_hash text,token_expires_at timestamptz);
create table public.property_share_requests(requester_property_id uuid,target_property_id uuid,status text,requested_permissions text[]);
create function omg_private.token_hash(uuid) returns text language sql immutable as $$ select md5($1::text) $$;
insert into public.properties values ('11111111-1111-4111-8111-111111111111'),('99999999-9999-4999-8999-999999999999');
insert into public.owners values ('00000000-0000-4000-8000-000000000001',true);
insert into public.owner_sessions values ('11111111-1111-4111-8111-111111111111','00000000-0000-4000-8000-000000000001',omg_private.token_hash('00000000-0000-4000-8000-000000000002'),now()+interval '1 hour');
\ir ../../supabase/migrations/20261218000100_pms_workspace.sql
\ir ../../supabase/migrations/20261218133500_pms_trial_assignment.sql
do $$
declare
 h uuid:='11111111-1111-4111-8111-111111111111';
 token uuid:='00000000-0000-4000-8000-000000000002';
 t uuid:='22222222-2222-4222-8222-222222222222';
 r uuid:='33333333-3333-4333-8333-333333333333';
 cat jsonb:=jsonb_build_array(jsonb_build_object('id',t,'name','Single','capacity',2,'price',60000,'rooms',jsonb_build_array(jsonb_build_object('id',r,'label','101')),'rules','[]'::jsonb));
 stay jsonb:=jsonb_build_object('id','new-55555555-5555-4555-8555-555555555555','name','Trial','typeId',t,'roomId',null,'in',1797552000000::bigint,'out',1797638400000::bigint,'price',60000,'channel','direct','statuses','[]'::jsonb);
 p jsonb;
 result jsonb;
 rejected boolean;
begin
 assert (public.pms_trial(token,h)->>'format')::int=2;
 assert (public.pms_trial(token,'99999999-9999-4999-8999-999999999999')->>'code')='denied';
 p:=jsonb_build_object('catalog',cat,'stays',jsonb_build_array(stay),'format',2);
 result:=public.pms_trial(token,h,0,p);
 assert (result->>'ok')::boolean;
 result:=public.pms_trial(token,h);
 assert result#>'{workspace,stays,0,roomId}'='null'::jsonb;
 assert (public.pms_trial(token,h,0,p)->>'code')='conflict';
 assert (public.pms_trial(token,h,1,p-'format')->>'code')='conflict';
 rejected:=false;
 begin
 perform public.pms_trial(token,h,1,jsonb_set(p,'{stays,0,typeId}',to_jsonb('99999999-9999-4999-8999-999999999999'::uuid)));
 exception when others then rejected:=true; end;
 assert rejected;
 result:=public.pms_trial(token,h,1,jsonb_set(p,'{stays,0,roomId}',to_jsonb(r)));
 assert (result->>'revision')::int=2;
 result:=public.pms_trial(token,h);
 assert result#>>'{workspace,stays,0,roomId}'=r::text;
 rejected:=false;
 begin
 perform public.pms_trial(token,h,2,jsonb_set(p,'{stays,0,statuses}','["Pinsent"]'::jsonb));
 exception when others then rejected:=true; end;
 assert rejected;
end $$;
