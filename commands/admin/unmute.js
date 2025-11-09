const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const mod = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Unmute a user (remove Muted role)')
    .addUserOption(o => o.setName('user').setDescription('User to unmute').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  async execute(interaction) {
    const target = interaction.options.getUser('user');
    if (!interaction.guild) return interaction.reply({ content: 'Use in server.', flags: 64 });
    try {
      await mod.removeMute(interaction.guild, target.id);
    } catch (err) {
      console.error('[unmute] error', err);
      return interaction.reply({ content: 'Failed to unmute user.', flags: 64 });
    }
    return interaction.reply({ content: `Unmuted ${target.tag}` });
  }
};