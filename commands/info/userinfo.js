const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Show information about a user')
    .addUserOption(opt => opt.setName('user').setDescription('User to get info about').setRequired(false)),
  async execute(interaction) {
    try {
      const targetUser = interaction.options.getUser('user') || interaction.user;
      const guild = interaction.guild;
      let member = null;
      if (guild) {
        try { member = await guild.members.fetch(targetUser.id); } catch {}
      }

      const embed = new EmbedBuilder()
        .setTitle(`User Info — ${targetUser.tag}`)
        .setThumbnail(targetUser.displayAvatarURL({ dynamic: true, size: 256 }))
        .addFields(
          { name: 'Username', value: `${targetUser.tag}`, inline: true },
          { name: 'ID', value: `${targetUser.id}`, inline: true },
          { name: 'Bot', value: `${targetUser.bot ? 'Yes' : 'No'}`, inline: true },
        )
        .setColor(0x00B0F4)
        .setTimestamp()
        .setFooter({ text: '@Diyy4a' });

      if (member) {
        embed.addFields(
          { name: 'Joined Server', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true },
          { name: 'Highest Role', value: `${member.roles.highest?.name || '—'}`, inline: true },
        );
      } else {
        embed.setFooter({ text: guild ? 'User not a member of this guild' : 'Global user info' });
      }

      await interaction.reply({ embeds: [embed] });
    } catch (err) {
      console.error('[userinfo] error', err);
      try { await interaction.reply({ content: 'Failed to display user info.', flags: 64 }); } catch {}
    }
  },
};