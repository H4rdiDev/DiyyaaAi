const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const mod = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Mute a user (assign Muted role). Duration optional (10m, 1h, 2d).')
    .addUserOption(o => o.setName('user').setDescription('User to mute').setRequired(true))
    .addStringOption(o => o.setName('duration').setDescription('Duration like 10m, 1h (optional)').setRequired(false))
    .addStringOption(o => o.setName('reason').setDescription('Reason').setRequired(false))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  async execute(interaction) {
    const target = interaction.options.getUser('user');
    const dur = interaction.options.getString('duration');
    const reason = interaction.options.getString('reason') || 'No reason provided';
    if (!interaction.guild) return interaction.reply({ content: 'Use in server.', flags: 64 });

    const ms = mod.parseDurationMs(dur);
    let unmuteAt = null;
    if (ms) unmuteAt = Date.now() + ms;

    try {
      await mod.applyMute(interaction.guild, target.id, unmuteAt);
    } catch (err) {
      console.error('[mute] error', err);
      return interaction.reply({ content: 'Failed to mute user. Check bot permissions/role hierarchy.', flags: 64 });
    }

    return interaction.reply({ content: `Muted ${target.tag}${unmuteAt ? ` for ${dur}` : ''} — ${reason}` });
  }
};