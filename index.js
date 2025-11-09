// index.js
const { REST, Routes, Client, GatewayIntentBits, Collection, Partials, ActivityType } = require('discord.js');
const { getVoiceConnection, AudioPlayerStatus } = require('@discordjs/voice');
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const configPath = path.join(__dirname, 'verifyConfig.json');
const database = require('./utils/database');
const musicPlayer = require('./utils/musicPlayer');

// ------------------------
// Console utilities
// ------------------------
const log = {
  info: (msg) => console.log(`\x1b[36m[INFO]\x1b[0m ${msg}`),
  success: (msg) => console.log(`\x1b[32m[SUCCESS]\x1b[0m ${msg}`),
  warn: (msg) => console.log(`\x1b[33m[WARN]\x1b[0m ${msg}`),
  error: (msg) => console.log(`\x1b[31m[ERROR]\x1b[0m ${msg}`),
  command: (msg) => console.log(`\x1b[34m[COMMAND]\x1b[0m ${msg}`), // biru
  verify: (msg) => console.log(`\x1b[32m[VERIFY]\x1b[0m ${msg}`),   // hijau
  line: () => console.log('\x1b[90m----------------------------------------------\x1b[0m'),
};

// ------------------------
// Configuration
// ------------------------
const deployOnStart = true; // Set false to skip command deployment
const guildDeploy = false;  // true = deploy ke GUILD (testing), false = global
const commands = [];

// ------------------------
// Load commands recursively
// ------------------------
function readCommands(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files = [];
  for (const e of entries) {
    const fullPath = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...readCommands(fullPath));
    else if (e.isFile() && e.name.endsWith('.js')) files.push(fullPath);
  }
  return files;
}

const commandFiles = readCommands(path.join(__dirname, 'commands'));
for (const file of commandFiles) {
  const command = require(file);
  if (command.data) commands.push(command.data.toJSON());
}

// ------------------------
// Deploy commands
// ------------------------
async function deployCommands() {
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    if (guildDeploy) {
      await rest.put(
        Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID),
        { body: commands }
      );
      log.success(`Slash commands registered to GUILD (${process.env.GUILD_ID})!`);
    } else {
      await rest.put(
        Routes.applicationCommands(process.env.CLIENT_ID),
        { body: commands }
      );
      log.success('Slash commands registered GLOBALLY!');
    }
  } catch (err) {
    log.error('Failed to register slash commands: ' + (err.message || err));
  }
}

// ------------------------
// Start bot
// ------------------------
(async () => {
  log.line();
  log.info('🟢 Starting Discord bot...');

  if (deployOnStart) {
    log.info(`Registering slash commands [mode: ${guildDeploy ? 'GUILD' : 'GLOBAL'}]`);
    await deployCommands();
    log.line();
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
    partials: [Partials.GuildMember],
  });

  // Attach commands collection
  client.commands = new Collection();
  for (const file of commandFiles) {
    const command = require(file);
    if (command.data && command.execute) client.commands.set(command.data.name, command);
  }

  // ------------------------
  // Load events
  // ------------------------
  try {
    require('./events/guildMemberAdd')(client);
    log.info('Loaded event: guildMemberAdd');
  } catch (e) {
    log.warn('Failed to load guildMemberAdd event: ' + (e.message || e));
  }

  try {
    require('./events/guildMemberRemove')(client);
    log.info('Loaded event: guildMemberRemove');
  } catch (e) {
    log.warn('Failed to load guildMemberRemove event: ' + (e.message || e));
  }

  try {
    const aiHandler = require('./events/aiHandler');
    if (aiHandler.name && aiHandler.execute) {
      client.on(aiHandler.name, (...args) => aiHandler.execute(...args));
      log.info('Loaded event: aiHandler');
    }
  } catch (e) {
    log.warn('Failed to load aiHandler event: ' + (e.message || e));
  }

  // Load moderation scheduler
  try {
    require('./utils/moderation').loadMutes(client);
    log.info('Loaded moderation scheduler');
  } catch (e) {
    log.warn('Failed to load moderation scheduler: ' + (e.message || e));
  }

  // Load auto-deafen voice state update event
  try {
    const voiceStateUpdate = require('./events/voiceStateUpdate');
    client.on(voiceStateUpdate.name, (oldState, newState) => voiceStateUpdate.execute(oldState, newState));
    log.info('Loaded event: voiceStateUpdate (auto-deafen)');
  } catch (e) {
    log.warn('Failed to load voiceStateUpdate event: ' + (e.message || e));
  }

  // ------------------------
  // Voice connection cleanup and DAVE protocol handling
  // ------------------------
  client.on('voiceStateUpdate', (oldState, newState) => {
    // Check if bot was disconnected from voice channel
    if (oldState.member.id === client.user.id && !newState.channelId) {
      const guildId = oldState.guild.id;
      const connection = getVoiceConnection(guildId);
      
      if (connection) {
        try {
          connection.destroy();
          log.info(`Bot was disconnected from voice channel in guild ${guildId}`);
        } catch (err) {
          log.error(`Error cleaning up voice connection: ${err.message}`);
        }
      }
    }
    
    // Check if bot is alone in voice channel
    if (newState.member.id !== client.user.id && newState.channelId) {
      const voiceChannel = newState.channel;
      const botMember = voiceChannel.members.get(client.user.id);
      
      if (botMember && voiceChannel.members.size === 1) {
        // Bot is alone, wait 30 seconds then disconnect
        setTimeout(() => {
          if (voiceChannel.members.size === 1 && voiceChannel.members.has(client.user.id)) {
            const connection = getVoiceConnection(newState.guild.id);
            if (connection) {
              try {
                connection.destroy();
                log.info(`Bot left voice channel in guild ${newState.guild.id} due to being alone`);
              } catch (err) {
                log.error(`Error disconnecting from voice channel: ${err.message}`);
              }
            }
          }
        }, 30000);
      }
    }
  });

  // Handle voice connection errors globally
  client.on('error', (error) => {
    if (error.message && error.message.includes('DAVE protocol')) {
      log.error('DAVE protocol error detected, this should be handled by @snazzah/davey package');
    }
  });

  // ------------------------
  // Ready event
  // ------------------------
  client.once('clientReady', async () => {
    log.success(`Bot is ready as \x1b[35m${client.user.tag}\x1b[0m`);
    log.info(`Loaded ${client.commands.size} commands`);
    
    // Initialize database
    try {
      await database.initialize();
      log.success('Database initialized successfully');
    } catch (error) {
      log.error('Failed to initialize database: ' + error.message);
    }
    
    log.line();

    const updatePresence = async () => {
      try {
        let totalMembers = 0;
        client.guilds.cache.forEach(guild => totalMembers += guild.memberCount);

        await client.user.setPresence({
          activities: [{
            name: `LIVE: ${totalMembers} members`,
            type: ActivityType.Streaming,
            url: 'https://twitch.tv/diyyaa',
          }],
          status: 'idle',
        });
      } catch (err) {
        log.error('[presence] setPresence error: ' + err);
      }
    };

    await updatePresence();
    client.on('guildMemberAdd', updatePresence);
    client.on('guildMemberRemove', updatePresence);
  });

  // ------------------------
  // Interaction handling with enhanced error management
  // ------------------------
  client.on('interactionCreate', async (interaction) => {
    try {
      // Slash commands
      if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);
        if (!command) return;

        const time = new Date().toISOString();
        log.command(`${interaction.user.tag} (${interaction.user.id}) used /${interaction.commandName} in guild: ${interaction.guild ? interaction.guild.name : 'DM'} channel: ${interaction.channel ? interaction.channel.name : 'DM'} at ${time}`);

        try {
          await command.execute(interaction);
        } catch (err) {
          log.error(`Error executing command ${interaction.commandName}: ${err.message || err}`);
          
          // Enhanced error handling for music commands
          let errorMessage = 'An error occurred while executing this command.';
          
          if (interaction.commandName.startsWith('play') || interaction.commandName.startsWith('skip') || 
              interaction.commandName.startsWith('stop') || interaction.commandName.startsWith('queue') || 
              interaction.commandName.startsWith('volume') || interaction.commandName.startsWith('nowplaying')) {
            
            if (err.message.includes('voice channel')) {
              errorMessage = '❌ You need to be in a voice channel to use music commands!';
            } else if (err.message.includes('permissions')) {
              errorMessage = '❌ I don\'t have permission to join your voice channel or manage roles!';
            } else if (err.message.includes('Failed to play')) {
              errorMessage = '❌ Failed to play the song. The video might be unavailable or restricted.';
            } else if (err.message.includes('No songs found')) {
              errorMessage = '❌ No songs found for your search query. Try a different search term.';
            } else if (err.message.includes('connection')) {
              errorMessage = '❌ Failed to connect to voice channel. Please try again.';
            }
          }
          
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: errorMessage, ephemeral: true });
          } else {
            await interaction.followUp({ content: errorMessage, ephemeral: true });
          }
        }
        return;
      }

      // Button interactions (verify + music controls)
      if (interaction.isButton()) {
        const customId = interaction.customId;

        // Verify button
        if (customId === 'custom-verify-btn') {
          const time = new Date().toISOString();
          log.verify(`${interaction.user.tag} (${interaction.user.id}) clicked verify button in guild: ${interaction.guild ? interaction.guild.name : 'DM'} channel: ${interaction.channel ? interaction.channel.name : 'DM'} at ${time}`);

          await interaction.deferReply({ ephemeral: true }).catch(() => {});

          // Load verify config
          let config;
          try {
            config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
          } catch {
            return interaction.editReply({ content: 'Verification configuration not found.' });
          }

          const guildConfig = config[interaction.guild.id];
          if (!guildConfig) return interaction.editReply({ content: 'Verification configuration not found for this server.' });

          let member = interaction.member;
          if (!member || !member.roles) {
            try {
              member = await interaction.guild.members.fetch(interaction.user.id);
            } catch (err) {
              log.error('Failed to fetch member: ' + (err.message || err));
              return interaction.editReply({ content: 'Failed to verify user.' });
            }
          }

          try {
            if (guildConfig.addRoleId) await member.roles.add(guildConfig.addRoleId);
            if (guildConfig.removeRoleId) await member.roles.remove(guildConfig.removeRoleId);
          } catch (err) {
            log.error('Failed to modify roles: ' + (err.message || err));
            return interaction.editReply({
              content:
                'Failed to update your roles. Make sure the bot has Manage Roles permission and roles are positioned correctly.',
            });
          }

          await interaction.editReply({ content: 'You have been verified! 🎉' });
          return;
        }

        // Music control buttons
        if (customId && customId.startsWith('music-')) {
          const guildId = interaction.guild?.id;
          if (!guildId) return;

          try {
            if (customId === 'music-prev') {
              const queue = musicPlayer.getQueue(guildId);
              const currentIdx = musicPlayer.getCurrentIndex(guildId);
              if (currentIdx <= 0) {
                return interaction.reply({
                  ephemeral: true,
                  embeds: [{
                    color: 0xffaa00,
                    title: '⏮️ Not Available',
                    description: 'You are at the first track. No previous track.',
                    timestamp: new Date().toISOString()
                  }]
                });
              }
              const prevTrack = queue[Math.max(0, currentIdx - 1)];
              musicPlayer.prev(guildId);
              return interaction.reply({
                ephemeral: true,
                embeds: [{
                  color: 0x00aaff,
                  title: '⏮️ Previous',
                  description: prevTrack ? `Playing previous: **${prevTrack.title}**` : 'Playing previous track.',
                  timestamp: new Date().toISOString()
                }]
              });
            }

            if (customId === 'music-next') {
              const queue = musicPlayer.getQueue(guildId);
              const current = queue[0];
              musicPlayer.skip(guildId);
              return interaction.reply({
                ephemeral: true,
                embeds: [{
                  color: 0x00ff00,
                  title: '⏭️ Skipped',
                  description: current ? `Skipped: **${current.title}**` : 'Skipped current track.',
                  timestamp: new Date().toISOString()
                }]
              });
            }

            if (customId === 'music-toggle') {
              const player = musicPlayer.players.get(guildId);
              if (!player) {
                return interaction.reply({ ephemeral: true, content: 'No active player found.' });
              }
              const status = player.state?.status;
              if (status === AudioPlayerStatus.Paused) {
                musicPlayer.resume(guildId);
                return interaction.reply({
                  ephemeral: true,
                  embeds: [{ color: 0x00ff88, title: '▶️ Resumed', description: 'Playback resumed.', timestamp: new Date().toISOString() }]
                });
              }
              // Treat Playing or other states as pause toggle
              musicPlayer.pause(guildId);
              return interaction.reply({
                ephemeral: true,
                embeds: [{ color: 0x00aaff, title: '⏸️ Paused', description: 'Playback paused.', timestamp: new Date().toISOString() }]
              });
            }

            if (customId === 'music-vol-up' || customId === 'music-vol-down') {
              const currentVol = musicPlayer.getVolume(guildId);
              const delta = customId === 'music-vol-up' ? 10 : -10;
              const newVol = Math.min(100, Math.max(1, currentVol + delta));
              musicPlayer.setVolume(guildId, newVol);
              return interaction.reply({
                ephemeral: true,
                embeds: [{ color: 0x00ff00, title: '🔊 Volume Updated', description: `Volume set to **${newVol}%**`, timestamp: new Date().toISOString() }]
              });
            }

            if (customId === 'music-queue') {
              const queue = musicPlayer.getQueue(guildId);
              if (queue.length === 0) {
                return interaction.reply({
                  ephemeral: true,
                  embeds: [{ color: 0xffaa00, title: '📄 Empty Queue', description: 'Queue is empty. Use /play to add songs!', timestamp: new Date().toISOString() }]
                });
              }

              // Build queue embed (compact)
              const sEmoji = '<:Spotify:1436624971961995264>';
              const yEmoji = '<:Youtube:1436625942079340584>';
              const platformEmoji = (url) => {
                if (!url) return '';
                const u = url.toLowerCase();
                if (u.includes('spotify.com')) return sEmoji;
                if (u.includes('youtube.com') || u.includes('youtu.be')) return yEmoji;
                return '';
              };
              const fmt = (sec) => {
                if (!sec || isNaN(sec) || sec <= 0) return '0:00';
                const m = Math.floor(sec / 60); const s = sec % 60; return `${m}:${s.toString().padStart(2, '0')}`;
              };
              let desc = '';
              queue.slice(0, 10).forEach((song, i) => {
                const status = i === 0 ? '🎵 **Now Playing:**\n' : '';
                const icon = platformEmoji(song.url);
                desc += `${status}\`${i + 1}.\` ${icon} [${song.title}](${song.url}) \`[${fmt(song.duration)}]\`\n`;
              });
              if (queue.length > 10) desc += `\n*... and ${queue.length - 10} more songs*\n`;

              const total = queue.reduce((t, s) => t + (typeof s.duration === 'number' ? s.duration : 0), 0);
              const embed = {
                color: 0x00aaff,
                title: '📋 Music Queue',
                description: desc,
                fields: [
                  { name: 'Queue Stats', value: `**Total Songs:** ${queue.length}\n**Total Duration:** ${fmt(total)}`, inline: true },
                  { name: 'Volume', value: `${musicPlayer.getVolume(guildId)}%`, inline: true }
                ],
                timestamp: new Date().toISOString()
              };
              return interaction.reply({ ephemeral: true, embeds: [embed] });
            }
          } catch (err) {
            log.error('Music control error: ' + (err.message || err));
            return interaction.reply({ ephemeral: true, content: `Failed to process action: ${err.message || err}` });
          }

          return; // handled
        }
      }
    } catch (err) {
      log.error(err.message || err);
    }
  });

  // ------------------------
  // Login
  // ------------------------
  client.login(process.env.DISCORD_TOKEN);
})();
