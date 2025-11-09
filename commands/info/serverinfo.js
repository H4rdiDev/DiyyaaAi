const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('serverinfo')
    .setDescription('Show information about this server'),
  async execute(interaction) {
    try {
      const guild = interaction.guild;
      if (!guild) return interaction.reply({ content: 'Perintah hanya bisa dijalankan di dalam server.', flags: 64 });

      // fetch owner to get tag
      let ownerTag = guild.ownerId || 'Unknown';
      try {
        const owner = await guild.fetchOwner();
        ownerTag = `${owner.user.tag}`;
      } catch {}

      const channels = guild.channels.cache;
      const textCount = channels.filter(c => c.type === 0).size; // ChannelType.GuildText = 0 (v14 mapping)
      const voiceCount = channels.filter(c => c.type === 2).size; // ChannelType.GuildVoice = 2

      const embed = new EmbedBuilder()
        .setTitle(`${guild.name} — Server Info`)
        .setThumbnail(guild.iconURL({ dynamic: true, size: 256 }))
        .addFields(
          { name: 'Owner', value: ownerTag, inline: true },
          { name: 'Created', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:R>`, inline: true },
          { name: 'Members', value: `${guild.memberCount}`, inline: true },
          { name: 'Boosts', value: `${guild.premiumSubscriptionCount || 0}`, inline: true },
          { name: 'Roles', value: `${guild.roles.cache.size}`, inline: true },
          { name: 'Channels', value: `Text: ${textCount} • Voice: ${voiceCount}`, inline: true },
        )
        .setColor(0x0099FF)
        .setTimestamp()
        .setFooter({ text: '@Diyy4a' });

      await interaction.reply({ embeds: [embed] });
    } catch (err) {
      console.error('[serverinfo] error', err);
      try { await interaction.reply({ content: 'Failed to display server info.', flags: 64 }); } catch {}
    }
  },
};