-- U-108: the read side of the free-tier quota. claim_scan_credit (20260914000000) is the only
-- reader of scan_usage today: the client learns its quota from a spent scan's 402. GET
-- /v1/entitlement needs the same figures BEFORE a scan, without spending one, so this function
-- mirrors claim_scan_credit's count exactly — the same table (scan_usage), the same rolling
-- 7-day window expression, the same literal limit (3) — and the route test asserts the verdict
-- of every claim and quota_status agree on used, limit and resetAt (one source of the figures).
-- resetAt is null while the window holds no scan: the first scan of a window fixes its end.

create or replace function public.quota_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  -- Mirrors claim_scan_credit: the limit is that function's v_limit, kept a literal here so the
  -- two functions answer the same figure (the test that reads both is the guard).
  v_limit constant int := 3;
  v_used  int;
  v_reset timestamptz;
begin
  v_owner := nullif(current_setting('app.user_id', true), '')::uuid;
  if v_owner is null then
    raise exception 'quota_status requires an authenticated user' using errcode = '42501';
  end if;

  select count(*)::int, min(created_at) + interval '7 days'
    into v_used, v_reset
    from public.scan_usage
   where user_id = v_owner and created_at > now() - interval '7 days';

  return jsonb_build_object('used', v_used, 'limit', v_limit, 'resetAt', v_reset);
end;
$$;

revoke all on function public.quota_status() from public, coachcal_api;
grant execute on function public.quota_status() to coachcal_api;
