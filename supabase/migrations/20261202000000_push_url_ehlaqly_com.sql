-- The site moved to https://ehlaqly.com (Railway). The every-minute push job calls the new address.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from cron.job where jobname = 'ehlaqly-push') then
    perform cron.unschedule('ehlaqly-push');
    perform cron.schedule('ehlaqly-push', '* * * * *',
      $c$select net.http_post(url := 'https://ehlaqly.com/api/push/flush', body := '{}'::jsonb)$c$);
  end if;
exception when others then raise notice 'push schedule not changed: %', sqlerrm;
end $$;
