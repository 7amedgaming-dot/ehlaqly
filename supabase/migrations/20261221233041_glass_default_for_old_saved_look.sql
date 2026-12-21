-- R3.6 (owner, 2026-12-22): light Liquid Glass is the default for everyone who has not picked a look.
-- Until 2026-12-20 the default was light + «احترافي», and saving any other setting stored that pair on the account,
-- so it reads like a choice. Drop exactly that pair once: the app then falls back to its default.
-- Any other saved look, and every other setting, stays as it is.
update public.user_settings set prefs = prefs - 'style' - 'theme'
where prefs ->> 'style' = 'pro' and prefs ->> 'theme' = 'light';
