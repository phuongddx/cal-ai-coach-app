import { describeSql } from '../testing/sqlHarness';

// Invariant I2 for the account tables: the API role (coachcal_api) holds no privilege on them and
// reaches them only through the SECURITY DEFINER functions.
const AUTH_TABLES = [
  'users',
  'auth_identities',
  'auth_sessions',
  'auth_otp_codes',
  'auth_one_time_codes',
] as const;

async function sqlState(run: Promise<unknown>): Promise<string | undefined> {
  try {
    await run;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
}

describeSql('account tables and functions as coachcal_api (SQL-backed)', (harness) => {
  it.each(AUTH_TABLES)('coachcal_api cannot SELECT directly from %s', async (table) => {
    const h = harness();
    const { userId } = await h.newUser();
    const state = await sqlState(
      h.db.withUser(userId, (query) => query(`SELECT * FROM public.${table} LIMIT 1`)),
    );
    expect(state).toBe('42501'); // insufficient_privilege
  });

  it.each(AUTH_TABLES)('coachcal_api cannot write to %s directly', async (table) => {
    const h = harness();
    const { userId } = await h.newUser();
    expect(
      await sqlState(h.db.withUser(userId, (query) => query(`DELETE FROM public.${table}`))),
    ).toBe('42501');
    expect(
      await sqlState(
        h.db.withUser(userId, (query) => query(`UPDATE public.${table} SET created_at = now()`)),
      ),
    ).toBe('42501');
  });

  it('the App Store entry points are executable by coachcal_api, the shared writer and the two dropped functions are not', async () => {
    const h = harness();
    const { userId } = await h.newUser();
    const direct = await sqlState(
      h.db.withUser(userId, (query) =>
        query('SELECT public.appstore_entitlement_write($1, $2, true, null, null, 1)', ['oti', 'prod']),
      ),
    );
    expect(direct).toBe('42501');
    const [row] = await h.owner<{ notification: boolean; bind: boolean; dropped: number }[]>`
      SELECT has_function_privilege('coachcal_api', 'public.appstore_notification_apply(jsonb)', 'EXECUTE') AS notification,
             has_function_privilege('coachcal_api', 'public.appstore_entitlement_bind(jsonb)', 'EXECUTE') AS bind,
             (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'public' AND p.proname IN ('webhook_apply', 'apply_webhook_event')) AS dropped`;
    expect(row).toEqual({ notification: true, bind: true, dropped: 0 });
  });

  it('the internal user-shape helper is not executable by coachcal_api', async () => {
    const h = harness();
    const { userId } = await h.newUser();
    const state = await sqlState(
      h.db.withUser(userId, (query) =>
        query('SELECT public.auth_user_json($1::uuid)', [crypto.randomUUID()]),
      ),
    );
    expect(state).toBe('42501');
  });

  it('appstore_notification_apply validates its input before anything is written', async () => {
    const h = harness();
    const { userId } = await h.newUser();
    const ok = {
      eventId: 'n-priv',
      originalTransactionId: 'oti',
      productId: 'p',
      active: true,
      expiresAt: null,
      userId: null,
      timestampMs: 1,
    };
    const bad: unknown[] = [
      [],
      {},
      { ...ok, surprise: 1 },
      { ...ok, eventId: '' },
      { ...ok, active: 'yes' },
      { ...ok, timestampMs: 'soon' },
      { ...ok, expiresAt: 'not-a-date' },
      { ...ok, userId: 'not-a-uuid' },
      { ...ok, originalTransactionId: null },
      { ...ok, timestampMs: null },
    ];
    for (const payload of bad) {
      const state = await sqlState(
        h.db.withUser(userId, (query) => query('SELECT public.appstore_notification_apply($1::jsonb)', [payload])),
      );
      expect(state).toBe('P0001');
    }
    const [ledger] = await h.owner<{ n: number }[]>`SELECT count(*)::int AS n FROM public.webhook_events WHERE event_id = 'n-priv'`;
    expect(ledger?.n).toBe(0);
  });

  it('appstore_entitlement_bind needs a caller, validates its input and binds the caller only', async () => {
    const h = harness();
    const { userId } = await h.newUser();
    const ok = {
      originalTransactionId: 'oti-priv',
      productId: 'p',
      active: true,
      expiresAt: null,
      userId: null,
      timestampMs: 1,
    };
    expect(
      await sqlState(h.db.withUser('', (query) => query('SELECT public.appstore_entitlement_bind($1::jsonb)', [ok]))),
    ).toBe('42501');
    expect(
      await sqlState(
        h.db.withUser(userId, (query) =>
          query('SELECT public.appstore_entitlement_bind($1::jsonb)', [{ ...ok, userId: crypto.randomUUID() }]),
        ),
      ),
    ).toBe('42501');
    for (const payload of [[], { ...ok, eventId: 'e' }, { ...ok, active: null }, { ...ok, productId: null }]) {
      expect(
        await sqlState(
          h.db.withUser(userId, (query) => query('SELECT public.appstore_entitlement_bind($1::jsonb)', [payload])),
        ),
      ).toBe('P0001');
    }
  });

  it('account_delete and the session writers need an authenticated user', async () => {
    const h = harness();
    const none = '';
    expect(
      await sqlState(h.db.withUser(none, (query) => query('SELECT public.account_delete()'))),
    ).toBe('42501');
    expect(
      await sqlState(
        h.db.withUser(none, (query) =>
          query('SELECT public.auth_session_revoke($1::uuid)', [crypto.randomUUID()]),
        ),
      ),
    ).toBe('42501');
    expect(
      await sqlState(
        h.db.withUser(none, (query) => query('SELECT public.sync_records_get($1::uuid[])', [[]])),
      ),
    ).toBe('42501');
    expect(
      await sqlState(
        h.db.withUser(none, (query) => query('SELECT public.sync_ops_seen($1::uuid[])', [[]])),
      ),
    ).toBe('42501');
  });
});
