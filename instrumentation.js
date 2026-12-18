// Runs once when the server starts. At start, then every hour: ends free Premium trials that are over,
// and deletes accounts whose owners asked for it more than 30 days ago.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const [{ getDb }, { endExpiredTrials, grantLaunchTrial }, { purgeDeletedAccounts }] = await Promise.all([import('./lib/db'), import('./lib/trials'), import('./lib/account-deletion')]);
  const sweep = async () => {
    try {
      // Once ever (it records itself in "migrations"): every store not paying for Premium gets a 3-month trial.
      const r = await grantLaunchTrial(await getDb());
      if (r) console.log(`Premium trial: started for ${r.started} store(s), extended for ${r.extended}`);
    } catch (err) {
      console.error('Giving the Premium trial failed:', err);
    }
    try {
      const n = await endExpiredTrials(await getDb());
      if (n) console.log(`Ended ${n} Premium trial(s)`);
    } catch (err) {
      console.error('Ending expired trials failed:', err);
    }
    try {
      const { users, stores } = await purgeDeletedAccounts(await getDb());
      if (users || stores) console.log(`Deleted ${users} account(s) and ${stores} store(s) 30 days after their owners asked`);
    } catch (err) {
      console.error('Deleting closed accounts failed:', err);
    }
  };
  setTimeout(sweep, 15 * 1000).unref();
  setInterval(sweep, 60 * 60 * 1000).unref();
}
