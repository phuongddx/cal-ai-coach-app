-- ---------------------------------------------------------------------------
-- App Store billing: App Store Server Notifications V2 and purchase verification replace the
-- purchase-provider webhook. The two old entry points go; two new SECURITY DEFINER functions come.
-- ---------------------------------------------------------------------------

drop function if exists public.webhook_apply(jsonb);
drop function if exists public.apply_webhook_event(jsonb);

-- ---------------------------------------------------------------------------
-- webhook_events and entitlements keep their shape; what their columns hold changes.
-- ---------------------------------------------------------------------------
comment on table public.webhook_events is
  'Exactly-once ledger of App Store Server Notification V2 notificationUUIDs (event_id).';

comment on table public.entitlements is
  'One row per App Store subscription and product. Written only by appstore_notification_apply and appstore_entitlement_bind.';
comment on column public.entitlements.app_user_id is
  'App Store originalTransactionId: one subscription keeps it through renewals, upgrades and downgrades.';
comment on column public.entitlements.entitlement_id is
  'App Store productId of the subscription.';
comment on column public.entitlements.user_id is
  'The CoachCal user: the notification''s appAccountToken when it is a UUID (the app passes the session user''s id), or the user that sent the verified transaction to POST /v1/billing/verify.';
comment on column public.entitlements.last_event_ms is
  'signedDate (Unix ms) of the newest notification or verified transaction applied; an older one never overwrites state.';

-- ---------------------------------------------------------------------------
-- appstore_entitlement_write: the one upsert both entry points share. Not executable by the API
-- role; the two functions below call it as the owner.
--
-- One subscription (originalTransactionId) is one entitlement: after any applied write the rows of
-- its other products are inactive, so an upgrade or a downgrade never leaves the old product's row
-- granting access beside the new one.
-- ---------------------------------------------------------------------------
create or replace function public.appstore_entitlement_write(
  p_original_transaction_id text,
  p_product_id              text,
  p_active                  boolean,
  p_expires_at              timestamptz,
  p_user_id                 uuid,
  p_timestamp_ms            bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.entitlements
    (app_user_id, entitlement_id, active, expires_at, product_id, user_id, last_event_ms, updated_at)
  values
    (p_original_transaction_id, p_product_id, p_active, p_expires_at, p_product_id, p_user_id,
     coalesce(p_timestamp_ms, 0), now())
  on conflict (app_user_id, entitlement_id) do update
    set active        = excluded.active,
        -- An event that states no period end (a revoke keeps the stored expiry) must not erase it:
        -- that would turn a time-boxed entitlement into a never-expiring one.
        expires_at    = coalesce(excluded.expires_at, public.entitlements.expires_at),
        product_id    = excluded.product_id,
        user_id       = coalesce(excluded.user_id, public.entitlements.user_id),
        last_event_ms = greatest(excluded.last_event_ms, public.entitlements.last_event_ms),
        updated_at    = now();

  update public.entitlements
     set active = false, updated_at = now()
   where app_user_id = p_original_transaction_id
     and entitlement_id <> p_product_id
     and active;
end;
$$;

-- ---------------------------------------------------------------------------
-- appstore_notification_apply: exactly-once ingestion of one App Store Server Notification V2.
-- The ledger insert and the entitlement write commit in this single call.
-- p_event has exactly these keys (values may be null where noted):
--   eventId                 notificationUUID, text 1..255
--   originalTransactionId   text 1..255; null only for a ledger-only event (active null)
--   productId               text 1..255; null only for a ledger-only event
--   active                  true grants, false revokes, null records the event and changes nothing
--   expiresAt               ISO timestamp or null (null keeps the stored expiry)
--   userId                  UUID text or null (null keeps the stored user)
--   timestampMs             the notification's signedDate in Unix ms
-- Answers {applied:false} for a notification seen before or a ledger-only one, and
-- {applied:false, stale:true} when the subscription already holds newer state.
-- ---------------------------------------------------------------------------
create or replace function public.appstore_notification_apply(p_event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key       text;
  v_allowed   constant text[] := array[
    'eventId', 'originalTransactionId', 'productId', 'active', 'expiresAt', 'userId', 'timestampMs'];
  v_event_id  text;
  v_oti       text;
  v_product   text;
  v_active    boolean;
  v_expires   timestamptz;
  v_user      uuid;
  v_ms        bigint;
  v_applied   bigint;
  v_inserted  boolean;
begin
  if p_event is null or jsonb_typeof(p_event) <> 'object' then
    raise exception 'appstore_notification_apply expects a jsonb object' using errcode = 'P0001';
  end if;
  for v_key in select jsonb_object_keys(p_event) loop
    if not (v_key = any (v_allowed)) then
      raise exception 'appstore notification event has an unknown field' using errcode = 'P0001';
    end if;
  end loop;
  foreach v_key in array v_allowed loop
    if not (p_event ? v_key) then
      raise exception 'appstore notification event is missing a field' using errcode = 'P0001';
    end if;
  end loop;

  if jsonb_typeof(p_event -> 'eventId') is distinct from 'string'
     or length(p_event ->> 'eventId') not between 1 and 255 then
    raise exception 'eventId must be a text of 1 to 255 characters' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_event -> 'active') not in ('boolean', 'null') then
    raise exception 'active must be a boolean or null' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_event -> 'expiresAt') not in ('string', 'null')
     or jsonb_typeof(p_event -> 'userId') not in ('string', 'null')
     or jsonb_typeof(p_event -> 'originalTransactionId') not in ('string', 'null')
     or jsonb_typeof(p_event -> 'productId') not in ('string', 'null') then
    raise exception 'appstore notification event fields have the wrong type' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_event -> 'timestampMs') not in ('number', 'null') then
    raise exception 'timestampMs must be a number or null' using errcode = 'P0001';
  end if;

  v_event_id := p_event ->> 'eventId';
  v_oti      := p_event ->> 'originalTransactionId';
  v_product  := p_event ->> 'productId';
  if v_oti is not null and length(v_oti) not between 1 and 255
     or v_product is not null and length(v_product) not between 1 and 255 then
    raise exception 'appstore notification event fields have an invalid length' using errcode = 'P0001';
  end if;

  -- Cast before the ledger insert: a malformed event aborts with nothing written, so Apple's retry
  -- can succeed.
  begin
    v_active  := (p_event ->> 'active')::boolean;
    v_expires := (p_event ->> 'expiresAt')::timestamptz;
    v_user    := (p_event ->> 'userId')::uuid;
    v_ms      := (p_event ->> 'timestampMs')::bigint;
  exception
    when invalid_datetime_format or invalid_text_representation or numeric_value_out_of_range
         or datetime_field_overflow then
      raise exception 'appstore notification event fields must use canonical timestamp, UUID and integer forms'
        using errcode = 'P0001';
  end;
  if v_active is not null and (v_oti is null or v_product is null or v_ms is null) then
    raise exception 'a grant or revoke needs originalTransactionId, productId and timestampMs'
      using errcode = 'P0001';
  end if;

  insert into public.webhook_events (event_id)
  values (v_event_id)
  on conflict (event_id) do nothing
  returning true into v_inserted;

  if v_inserted is not true then
    return jsonb_build_object('applied', false);
  end if;

  -- A ledger-only event is recorded and changes nothing.
  if v_active is null then
    return jsonb_build_object('applied', false);
  end if;

  -- Out-of-order guard: Apple delivers at least once with no ordering guarantee, so a late older
  -- notification must not overwrite newer state of the same subscription. The advisory lock makes
  -- the comparison race-free against concurrent deliveries.
  perform pg_advisory_xact_lock(0, hashtext(v_oti) & 2147483647);

  select max(e.last_event_ms) into v_applied
    from public.entitlements e
   where e.app_user_id = v_oti;

  if v_applied is not null and v_ms < v_applied then
    return jsonb_build_object('applied', false, 'stale', true);
  end if;

  perform public.appstore_entitlement_write(v_oti, v_product, v_active, v_expires, v_user, v_ms);
  return jsonb_build_object('applied', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- appstore_entitlement_bind: binds a transaction the app sent after a purchase or a restore (its
-- JWS already verified by the API) to the signed-in user. No ledger: the same transaction sent
-- again is a legitimate restore. The user is always the caller.
-- p_event has exactly these keys: originalTransactionId, productId, active, expiresAt, userId,
-- timestampMs. `userId` must be null or the caller's id; the caller comes from app.user_id.
-- An older signed transaction never overwrites newer state (it still binds the user): this keeps a
-- replayed old JWS from bringing back access a later refund or expiry took away.
-- ---------------------------------------------------------------------------
create or replace function public.appstore_entitlement_bind(p_event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller    uuid := nullif(current_setting('app.user_id', true), '')::uuid;
  v_key       text;
  v_allowed   constant text[] := array[
    'originalTransactionId', 'productId', 'active', 'expiresAt', 'userId', 'timestampMs'];
  v_oti       text;
  v_product   text;
  v_active    boolean;
  v_expires   timestamptz;
  v_user      uuid;
  v_ms        bigint;
  v_applied   bigint;
begin
  if v_caller is null then
    raise exception 'appstore_entitlement_bind requires an authenticated user' using errcode = '42501';
  end if;
  if p_event is null or jsonb_typeof(p_event) <> 'object' then
    raise exception 'appstore_entitlement_bind expects a jsonb object' using errcode = 'P0001';
  end if;
  for v_key in select jsonb_object_keys(p_event) loop
    if not (v_key = any (v_allowed)) then
      raise exception 'appstore entitlement event has an unknown field' using errcode = 'P0001';
    end if;
  end loop;
  foreach v_key in array v_allowed loop
    if not (p_event ? v_key) then
      raise exception 'appstore entitlement event is missing a field' using errcode = 'P0001';
    end if;
  end loop;

  if jsonb_typeof(p_event -> 'originalTransactionId') is distinct from 'string'
     or jsonb_typeof(p_event -> 'productId') is distinct from 'string'
     or jsonb_typeof(p_event -> 'active') is distinct from 'boolean'
     or jsonb_typeof(p_event -> 'timestampMs') is distinct from 'number'
     or jsonb_typeof(p_event -> 'expiresAt') not in ('string', 'null')
     or jsonb_typeof(p_event -> 'userId') not in ('string', 'null') then
    raise exception 'appstore entitlement event fields have the wrong type' using errcode = 'P0001';
  end if;
  v_oti     := p_event ->> 'originalTransactionId';
  v_product := p_event ->> 'productId';
  if length(v_oti) not between 1 and 255 or length(v_product) not between 1 and 255 then
    raise exception 'appstore entitlement event fields have an invalid length' using errcode = 'P0001';
  end if;

  begin
    v_active  := (p_event ->> 'active')::boolean;
    v_expires := (p_event ->> 'expiresAt')::timestamptz;
    v_user    := (p_event ->> 'userId')::uuid;
    v_ms      := (p_event ->> 'timestampMs')::bigint;
  exception
    when invalid_datetime_format or invalid_text_representation or numeric_value_out_of_range
         or datetime_field_overflow then
      raise exception 'appstore entitlement event fields must use canonical timestamp, UUID and integer forms'
        using errcode = 'P0001';
  end;
  if v_user is not null and v_user <> v_caller then
    raise exception 'a transaction binds to the caller only' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(0, hashtext(v_oti) & 2147483647);

  select max(e.last_event_ms) into v_applied
    from public.entitlements e
   where e.app_user_id = v_oti;

  if v_applied is not null and v_ms < v_applied then
    update public.entitlements
       set user_id = v_caller, updated_at = now()
     where app_user_id = v_oti;
    return jsonb_build_object('applied', true, 'stale', true);
  end if;

  perform public.appstore_entitlement_write(v_oti, v_product, v_active, v_expires, v_caller, v_ms);
  return jsonb_build_object('applied', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: the helper stays private; the two entry points are executable by the API role.
-- ---------------------------------------------------------------------------
revoke all on function public.appstore_entitlement_write(text, text, boolean, timestamptz, uuid, bigint) from public, coachcal_api;
revoke all on function public.appstore_notification_apply(jsonb) from public, coachcal_api;
revoke all on function public.appstore_entitlement_bind(jsonb) from public, coachcal_api;
grant execute on function public.appstore_notification_apply(jsonb) to coachcal_api;
grant execute on function public.appstore_entitlement_bind(jsonb) to coachcal_api;
