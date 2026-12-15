// Runs once when the server starts. Ends free Premium trials that are over: at start, then every hour.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const [{ getDb }, { endExpiredTrials }] = await Promise.all([import('./lib/db'), import('./lib/trials')]);
  const sweep = async () => {
    try {
      const n = await endExpiredTrials(await getDb());
      if (n) console.log(`Ended ${n} Premium trial(s)`);
    } catch (err) {
      console.error('Ending expired trials failed:', err);
    }
  };
  setTimeout(sweep, 15 * 1000).unref();
  setInterval(sweep, 60 * 60 * 1000).unref();
}
