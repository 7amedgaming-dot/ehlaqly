-- Late grace = 10 minutes (owner's master plan R10.11: «سماح تأخير 10 دقائق ثم انتظار أو إلغاء أو نقل للدور»).
-- The rule itself already exists (settle_shop / expire_grace): when a called customer doesn't arrive within the
-- shop's grace, they move back in the queue once, and a second miss cancels the turn. Only the default changes
-- from 5 to 10 minutes; shops still on the old default move to 10, a shop that chose its own value keeps it.
alter table shops alter column grace_minutes set default 10;
update shops set grace_minutes = 10 where grace_minutes = 5;
