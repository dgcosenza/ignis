// Wall-clock-aligned periodic timer replacing node-schedule (eliminates
// vulnerable transitive cron-parser <=5.10.0 / GHSA-r9w7-75q6-r884).
function scheduleAligned(intervalMs, task) {
  const delayMs = intervalMs - (Date.now() % intervalMs);
  let intervalId = null;
  let cancelled = false;
  const timeoutId = setTimeout(() => {
    if (cancelled) return;
    task();
    if (cancelled) return;
    intervalId = setInterval(task, intervalMs);
  }, delayMs);
  return {
    cancel() {
      cancelled = true;
      clearTimeout(timeoutId);
      if (intervalId !== null) clearInterval(intervalId);
    },
  };
}

const refreshWeather = require('./refreshWeather');
const refreshWeatherIfStale = require('./refreshWeatherIfStale');
const createWeatherTick = require('./weatherTick');
const clearWeatherData = require('./clearWeatherData');
const syncApps = require('./syncApps');
const createSyncTick = require('./syncTick');
const runStatusChecks = require('./runStatusChecks');
const { createStatusTick } = require('./statusTick');
const { appStatusMonitor, resolveStatusConfig } = require('./appStatusMonitor');
const { isActive } = require('./activity');
const Logger = require('./Logger');
const loadConfig = require('./loadConfig');
const logger = new Logger();

const readStatusIntervalMs = async () => {
  try {
    const config = await loadConfig();
    const { intervalSec } = resolveStatusConfig(config);
    return intervalSec * 1000;
  } catch {
    return 60 * 1000;
  }
};

module.exports = async function () {
  const initialIntervalMs = await readStatusIntervalMs();

  // One idle window shared by weather, app sync and status checks.
  const idleWindowMs = Math.max(initialIntervalMs * 2, 5 * 60 * 1000);

  // Weather jobs are always scheduled. The key is read on every run, so a key
  // added in Settings takes effect without a restart.
  // Update weather every 15 minutes, but only while a dashboard is being
  // viewed. Opening a dashboard after an idle period refreshes stale weather
  // (see GET /api/weather), so the widget does not wait for this tick.
  const weatherTick = createWeatherTick({
    isActive,
    idleWindowMs,
    loadConfig,
    refresh: refreshWeather,
    onError: (err) => logger.log(err.message, 'ERROR'),
  });
  const weatherJob = scheduleAligned(15 * 60 * 1000, weatherTick);

  // Fetch once at startup when the stored weather is older than one tick or
  // predates the forecast fields (first start after upgrading), so the widget
  // doesn't wait up to 15 minutes. A quick restart costs no extra API call.
  refreshWeatherIfStale().catch((err) =>
    logger.log(`Startup weather refresh failed: ${err.message}`, 'ERROR')
  );

  // Legacy weather rows are pruned once at startup, not on a schedule. The
  // fetch path keeps a single row updated in place, so only rows left over
  // from older versions ever need removing. server.js runs jobs() after
  // connectDB().
  clearWeatherData().catch((err) =>
    logger.log(`Weather cleanup failed: ${err.message}`, 'ERROR')
  );

  // Sync Docker/Kubernetes apps once a minute, but only while a dashboard is
  // being viewed (same idle window as status checks) and never overlapping a
  // run that is still in flight. The sync reads the dockerApps/kubernetesApps
  // flags each run, so toggling them in settings takes effect without a restart.
  // The startup sync below and POST /api/apps/sync always run.
  const syncTick = createSyncTick({
    isActive,
    syncApps,
    idleWindowMs,
    onError: (err) => logger.log(`App sync failed: ${err.message}`, 'ERROR'),
  });
  const syncJob = scheduleAligned(60 * 1000, syncTick);

  // Run one sync at startup so discovered apps appear promptly instead of after
  // the first scheduled tick.
  syncApps().catch((err) =>
    logger.log(`Initial app sync failed: ${err.message}`, 'ERROR')
  );

  // App health checks every statusCheckInterval seconds (config, default 60).
  // A self-rescheduling setTimeout re-reads statusCheckInterval from cached
  // config on each tick so changes in Settings take effect without a restart.
  // Pause probing when nobody is looking. The status dots are only consumed by an
  // open dashboard (which loads/polls GET /api/apps), so an unattended instance
  // shouldn't keep hitting every monitored host.
  const statusTick = createStatusTick({
    isActive,
    run: runStatusChecks,
    idleWindowMs,
    onError: (err) => logger.log(`Status checks failed: ${err.message}`, 'ERROR'),
  });

  let stopped = false;
  let statusTimer = null;

  const scheduleNextStatusTick = (delayMs) => {
    if (stopped) return;
    statusTimer = setTimeout(async () => {
      statusTimer = null;
      if (stopped) return;
      await statusTick();
      if (stopped) return;
      const nextIntervalMs = await readStatusIntervalMs();
      scheduleNextStatusTick(nextIntervalMs);
    }, delayMs);
  };

  scheduleNextStatusTick(initialIntervalMs);
  await appStatusMonitor.start();

  return {
    stop() {
      stopped = true;
      weatherJob.cancel();
      syncJob.cancel();
      if (statusTimer !== null) {
        clearTimeout(statusTimer);
        statusTimer = null;
      }
      appStatusMonitor.stop();
    },
  };
};
