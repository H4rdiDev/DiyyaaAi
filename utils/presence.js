const { ActivityType } = require('discord.js');

module.exports = (client, options = {}) => {
  const activities = options.activities || [
    'with /help',
    'on diyy4a.ai',
    'verifying users',
  ];
  const interval = typeof options.interval === 'number' ? options.interval : 30_000; // ms
  const status = options.status || 'online'; // 'online' | 'idle' | 'dnd' | 'invisible'

  let idx = 0;
  let started = false;
  const setPresence = async () => {
    if (!client.user) return;
    const name = activities[idx % activities.length];
    idx++;
    try {
      await client.user.setPresence({
        activities: [{ name, type: ActivityType.Playing }],
        status,
      });
      // console.log('[presence] set to', name);
    } catch (err) {
      console.error('[presence] setPresence error:', err);
    }
  };

  const start = () => {
    if (started) return;
    started = true;
    setPresence();
    if (activities.length > 1) setInterval(setPresence, interval);
  };

  // Attach to both ready/clientReady for v14/v15 compatibility
  client.once('ready', start);
  client.once('clientReady', start);

  // If client already ready (hot-reload), start immediately
  if (client.isReady && client.isReady()) start();
};