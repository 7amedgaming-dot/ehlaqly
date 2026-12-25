-- Admin 4.0 4.8b (final review): admin changes that left no trace now go to the audit log, by the trigger the other tables use.
do $$
declare t record;
begin
  for t in select * from (values ('platform_expense_schedules', 'always', 'id'), ('platform_expense_skips', 'always', 'schedule_id'),
      ('faq', 'always', 'id'), ('review_suggestions', 'always', 'stars'), ('shop_rewards', 'staff', 'id')) v(tbl, mode, pk) loop
    execute format('create trigger platform_audit after insert or update or delete on %I for each row execute function platform_audit_row(%L, %L)', t.tbl, t.mode, t.pk);
  end loop;
end $$;
