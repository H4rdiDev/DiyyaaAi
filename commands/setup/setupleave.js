const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const fs = require('fs');
const path = require('path');
const configPath = path.join(__dirname, '..', '..', 'leaveConfig.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setupleave')
    .setDescription('Set the leave channel and message for this server')
    .addChannelOption(opt =>
      opt
        .setName('channel')
        .setDescription('Channel where the leave message will be sent')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt
        .setName('message')
        .setDescription('Leave message (use {mention}, {user}, {guild}, {count})')
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName('clear')
        .setDescription('Clear the leave configuration for this server')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    const guildId = interaction.guildId;
    if (!guildId)
      return interaction.reply({
        content: 'This command must be used inside a server.',
        flags: 64,
      });

    const clear = interaction.options.getBoolean('clear');
    let configs = {};
    try {
      if (fs.existsSync(configPath))
        configs = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      console.error('[setupleave] failed to read config', err);
      configs = {};
    }

    if (clear) {
      if (configs[guildId]) {
        delete configs[guildId];
        fs.writeFileSync(configPath, JSON.stringify(configs, null, 2), 'utf8');
        return interaction.reply({
          content: 'Leave configuration cleared for this server.',
          flags: 64,
        });
      } else {
        return interaction.reply({
          content: 'No leave configuration found for this server.',
          flags: 64,
        });
      }
    }

    const channel = interaction.options.getChannel('channel');
    const message = interaction.options.getString('message'); // optional

    const entry = { channelId: channel.id };
    if (message) entry.message = message;

    configs[guildId] = Object.assign({}, configs[guildId] || {}, entry);

    try {
      fs.writeFileSync(configPath, JSON.stringify(configs, null, 2), 'utf8');
      return interaction.reply({
        content: `Leave channel saved: <#${channel.id}>`,
        flags: 64,
      });
    } catch (err) {
      console.error('[setupleave] failed to write config', err);
      return interaction.reply({
        content: 'Failed to save configuration.',
        flags: 64,
      });
    }
  },
};
