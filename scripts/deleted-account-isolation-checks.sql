-- Only run on staging in an isolated BEGIN/ROLLBACK transaction after migration.

-- All identities below are synthetic and rolled back.
do $test$
declare deleted_ uuid:=gen_random_uuid(); fresh_ uuid:=gen_random_uuid(); active_ uuid:=gen_random_uuid();
  session_ uuid:=gen_random_uuid(); n int; allowed boolean;
begin
 insert into auth.users(id,email) values(deleted_,deleted_||'@example.invalid'),(fresh_,fresh_||'@example.invalid'),(active_,active_||'@example.invalid');
 insert into auth.sessions(id,user_id) values(session_,deleted_);
 insert into public.profiles(id,full_name,deleted_at) values(deleted_,'Deleted fixture',now()),(active_,'Active fixture',null);
 perform set_config('request.jwt.claim.sub',deleted_::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',deleted_,'role','authenticated','session_id',session_)::text,true);
 set local role authenticated;
 select count(*) into n from public.profiles where id=deleted_;
 if n<>0 then raise exception 'deleted profile readable'; end if;
 select public.session_alive() into allowed;
 if allowed then raise exception 'deleted account allowed'; end if;
 begin perform public.ensure_profile('Changed fixture',null); raise exception 'deleted account write accepted'; exception when sqlstate 'P0001' then if sqlerrm not like 'الحساب ده اتمسح%' then raise; end if; end;
 begin perform public.whoami(); raise exception 'deleted startup accepted'; exception when sqlstate 'P0001' then if sqlerrm not like 'الحساب ده اتمسح%' then raise; end if; end;
 perform public.delete_my_account();
 perform public.delete_my_account();
 reset role;
 if (select full_name from public.profiles where id=deleted_)<>'Deleted fixture' then raise exception 'tombstone changed'; end if;
 perform set_config('request.jwt.claim.sub',active_::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',active_,'role','authenticated')::text,true);
 set local role authenticated;
 select count(*) into n from public.profiles where id=active_;
 if n<>1 then raise exception 'active profile blocked'; end if;
 if (public.whoami()->>'id')::uuid is distinct from active_ then raise exception 'active startup blocked'; end if;
 perform public.ensure_profile('Active updated',null);
 reset role;
 perform set_config('request.jwt.claim.sub',fresh_::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',fresh_,'role','authenticated')::text,true);
 set local role authenticated;
 if (public.whoami()->>'id')::uuid is distinct from fresh_ then raise exception 'fresh startup blocked'; end if;
 perform public.ensure_profile('Fresh profile',null);
 select count(*) into n from public.profiles where id=fresh_;
 if n<>1 then raise exception 'fresh registration blocked'; end if;
 reset role;
 perform set_config('request.jwt.claim.sub','',true);
 perform set_config('request.jwt.claims','{}',true);
 set local role anon;
 if jsonb_array_length(public.plans_public())=0 then raise exception 'guest catalog blocked'; end if;
 reset role;
end $test$;
