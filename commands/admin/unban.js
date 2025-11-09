const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Unban a user by ID or mention')
    .addStringOption(opt => opt.setName('userid').setDescription('User ID to unban').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
  async execute(interaction) {
    const id = interaction.options.getString('userid');
    if (!interaction.guild) return interaction.reply({ content: 'This command can only be used in a server.', flags: 64 });
    try {
      await interaction.guild.bans.remove(id);
      return interaction.reply({ content: `Unbanned user ${id}` });
    } catch (err) {
      console.error('[unban] error', err);
      return interaction.reply({ content: 'Failed to unban. Make sure ID is correct and user is banned.', flags: 64 });
    }
  }
};