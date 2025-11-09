const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Kick a user from the server')
    .addUserOption(opt => opt.setName('user').setDescription('User to kick').setRequired(true))
    .addStringOption(opt => opt.setName('reason').setDescription('Reason').setRequired(false))
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
  async execute(interaction) {
    const target = interaction.options.getUser('user');
    const reason = interaction.options.getString('reason') || 'No reason provided';
    if (!interaction.guild) return interaction.reply({ content: 'This command can only be used in a server.', flags: 64 });
    const member = await interaction.guild.members.fetch(target.id).catch(()=>null);
    if (!member) return interaction.reply({ content: 'Member not found in guild.', flags: 64 });
    if (!member.kickable) return interaction.reply({ content: 'I cannot kick this user (permission/role hierarchy).', flags: 64 });
    await member.kick(reason).catch(err => {
      console.error('[kick] error', err);
      return interaction.reply({ content: 'Failed to kick user.', flags: 64 });
    });
    return interaction.reply({ content: `Kicked ${target.tag} — ${reason}` });
  }
};