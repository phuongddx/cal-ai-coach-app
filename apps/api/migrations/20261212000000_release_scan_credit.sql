-- Gives back the free-tier credit of a scan that ended without a result (a 404, a 422, a
-- 500 or a 502). claim_scan_credit (20260914000000) spends the credit before the pipeline
-- runs, ahead of the VLM calls, so the pipeline cannot know yet whether the scan will answer;
-- the route releases the claim once the answer says it did not.
--
-- The release is keyed on the caller (app.user_id), like the claim, and is a no-op for a scan
-- that holds no claim (an entitled user, a 402, a second release).

create or replace function public.release_scan_credit(p_scan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner    uuid;
  v_released int;
begin
  v_owner := nullif(current_setting('app.user_id', true), '')::uuid;
  if v_owner is null then
    raise exception 'release_scan_credit requires an authenticated user' using errcode = '42501';
  end if;

  -- A scan that once persisted a result keeps its credit: a replay of a consumed scanId that
  -- fails this time must not free the credit of the result the user already holds.
  delete from public.scan_usage
   where user_id = v_owner
     and scan_id = p_scan_id
     and not exists (
       select 1 from public.scans
        where user_id = v_owner and id = p_scan_id
     );

  get diagnostics v_released = row_count;
  return jsonb_build_object('released', v_released > 0);
end;
$$;

revoke all on function public.release_scan_credit(uuid) from public, coachcal_api;
grant execute on function public.release_scan_credit(uuid) to coachcal_api;
