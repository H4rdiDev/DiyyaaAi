const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const fs = require('fs');
const path = require('path');
const configPath = path.join(__dirname, '..', '..', 'welcomeConfig.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setupwelcome')
    .setDescription('Set the welcome channel and messages for this server')
    .addChannelOption(opt =>
      opt
        .setName('channel')
        .setDescription('Channel where the welcome message will be sent')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt
        .setName('message')
        .setDescription('Public welcome message (use {mention}, {user}, {guild}, {count})')
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt
        .setName('dm')
        .setDescription('Direct Message sent to new members (use {user}, {guild})')
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName('clear')
        .setDescription('Clear the welcome configuration for this server')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    const guildId = interaction.guildId;
    if (!guildId)
      return interaction.reply({ content: 'This command must be used inside a server.', flags: 64 });

    const clear = interaction.options.getBoolean('clear');
    let configs = {};

    try {
      if (fs.existsSync(configPath))
        configs = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      console.error('[setupwelcome] failed to read config', err);
      configs = {};
    }

    if (clear) {
      if (configs[guildId]) {
        delete configs[guildId];
        fs.writeFileSync(configPath, JSON.stringify(configs, null, 2), 'utf8');
        return interaction.reply({
          content: 'Welcome configuration has been cleared for this server.',
          flags: 64,
        });
      } else {
        return interaction.reply({
          content: 'No existing welcome configuration found for this server.',
          flags: 64,
        });
      }
    }

    const channel = interaction.options.getChannel('channel');
    const message = interaction.options.getString('message');
    const dm = interaction.options.getString('dm');

    const entry = { channelId: channel.id };
    if (message) entry.message = message;
    if (dm) entry.dmMessage = dm;

    // preserve other existing fields if any
    configs[guildId] = Object.assign({}, configs[guildId] || {}, entry);

    try {
      fs.writeFileSync(configPath, JSON.stringify(configs, null, 2), 'utf8');
      return interaction.reply({
        content: `Welcome channel saved: <#${channel.id}>`,
        flags: 64,
      });
    } catch (err) {
      console.error('[setupwelcome] failed to write config', err);
      return interaction.reply({
        content: 'Failed to save configuration.',
        flags: 64,
      });
    }
  },
};
