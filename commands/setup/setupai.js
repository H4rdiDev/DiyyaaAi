const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const fs = require('fs');
const path = require('path');
const configPath = path.join(__dirname, '..', '..', 'aiConfig.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setupai')
    .setDescription('Set the AI chat channel for this server')
    .addChannelOption(opt =>
      opt
        .setName('channel')
        .setDescription('Channel where AI chat will be active (no prefix needed)')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addBooleanOption(opt =>
      opt
        .setName('clear')
        .setDescription('Clear the Ai configuration for this server')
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
      console.error('[setupai] failed to read config', err);
      configs = {};
    }

    if (clear) {
      if (configs[guildId]) {
        delete configs[guildId];
        fs.writeFileSync(configPath, JSON.stringify(configs, null, 2), 'utf8');
        return interaction.reply({
          content: '✅ Diyyaa AI chat configuration cleared for this server.',
          flags: 64,
        });
      } else {
        return interaction.reply({
          content: '❌ No AI configuration found for this server.',
          flags: 64,
        });
      }
    }

    const channel = interaction.options.getChannel('channel');

    configs[guildId] = { channelId: channel.id };

    try {
      fs.writeFileSync(configPath, JSON.stringify(configs, null, 2), 'utf8');
      return interaction.reply({
        content: `✅ Diyyaa AI chat channel set to <#${channel.id}>\n\nUsers can now chat with AI in that channel without using any prefix!`,
        flags: 64,
      });
    } catch (err) {
      console.error('[setupai] failed to write config', err);
      return interaction.reply({
        content: '❌ Failed to save configuration.',
        flags: 64,
      });
    }
  },
};