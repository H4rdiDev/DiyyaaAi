const fs = require('fs');
const path = require('path');
const mutesPath = path.join(__dirname, '..', 'mutes.json');

function readMutes() {
  try { return JSON.parse(fs.readFileSync(mutesPath, 'utf8') || '[]'); } catch { return []; }
}
function writeMutes(arr) { fs.writeFileSync(mutesPath, JSON.stringify(arr, null, 2), 'utf8'); }

function parseDurationMs(str) {
  if (!str) return null;
  const m = str.match(/^(\d+)(s|m|h|d)?$/i);
  if (!m) return null;
  const n = Number(m[1]); const unit = (m[2] || 's').toLowerCase();
  const map = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return n * (map[unit] || 1000);
}

async function ensureMutedRole(guild) {
  let role = guild.roles.cache.find(r => r.name === 'Muted');
  if (role) return role;
  try {
    role = await guild.roles.create({ name: 'Muted', reason: 'Create mute role', permissions: [] });
  } catch (e) {
    throw new Error('Cannot create Muted role: ' + (e.message || e));
  }
  // try to set channel overrides (best-effort)
  try {
    for (const [, ch] of guild.channels.cache) {
      if (!ch.permissionsFor) continue;
      // skip categories? still apply
      await ch.permissionOverwrites.create(role, {
        SendMessages: false,
        AddReactions: false,
        Speak: false
      }).catch(()=>{});
    }
  } catch {}
  return role;
}

async function applyMute(guild, userId, unmuteAt = null) {
  const member = await guild.members.fetch(userId).catch(()=>null);
  if (!member) throw new Error('Member not found');
  const role = await ensureMutedRole(guild);
  await member.roles.add(role, 'Muted by bot');
  if (unmuteAt) {
    const arr = readMutes();
    arr.push({ guildId: guild.id, userId, unmuteAt });
    writeMutes(arr);
    scheduleUnmute(guild.client, guild.id, userId, unmuteAt);
  }
}

async function removeMute(guild, userId) {
  const member = await guild.members.fetch(userId).catch(()=>null);
  if (member) {
    const role = guild.roles.cache.find(r => r.name === 'Muted');
    if (role && member.roles.cache.has(role.id)) await member.roles.remove(role, 'Unmuted by bot');
  }
  // remove from mutes.json
  const arr = readMutes().filter(x => !(x.guildId === guild.id && x.userId === userId));
  writeMutes(arr);
}

function scheduleUnmute(client, guildId, userId, unmuteAt) {
  const delay = unmuteAt - Date.now();
  if (delay <= 0) {
    // immediate attempt
    const g = client.guilds.cache.get(guildId);
    if (g) removeMute(g, userId).catch(()=>{});
    return;
  }
  setTimeout(async () => {
    const g = client.guilds.cache.get(guildId);
    if (g) await removeMute(g, userId).catch(()=>{});
    // cleanup persisted mutes
    const arr = readMutes().filter(x => !(x.guildId === guildId && x.userId === userId));
    writeMutes(arr);
  }, delay);
}

function loadMutes(client) {
  const arr = readMutes();
  for (const m of arr) {
    scheduleUnmute(client, m.guildId, m.userId, m.unmuteAt);
  }
}

module.exports = { parseDurationMs, ensureMutedRole, applyMute, removeMute, loadMutes, readMutes };