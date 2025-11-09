const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Ban a user from the server')
    .addUserOption(opt => opt.setName('user').setDescription('User to ban').setRequired(true))
    .addStringOption(opt => opt.setName('reason').setDescription('Reason').setRequired(false))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
  async execute(interaction) {
    const target = interaction.options.getUser('user');
    const reason = interaction.options.getString('reason') || 'No reason provided';
    if (!interaction.guild) return interaction.reply({ content: 'This command can only be used in a server.', flags: 64 });
    await interaction.guild.bans.create(target.id, { reason }).catch(err => {
      console.error('[ban] error', err);
      return interaction.reply({ content: 'Failed to ban user.', flags: 64 });
    });
    return interaction.reply({ content: `Banned ${target.tag} — ${reason}` });
  }
};