const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const os = require('os');
const process = require('process');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('info')
    .setDescription('Show detailed bot information'),
  async execute(interaction) {
    try {
      const client = interaction.client;

      // Bot stats
      const uptimeSec = Math.floor(process.uptime());
      const totalMem = (os.totalmem() / 1024 / 1024).toFixed(2); // MB
      const freeMem = (os.freemem() / 1024 / 1024).toFixed(2); // MB
      const usedMem = (totalMem - freeMem).toFixed(2);

      // Count users, channels, roles across all guilds
      let totalUsers = 0, totalChannels = 0, totalRoles = 0;
      client.guilds.cache.forEach(guild => {
        totalUsers += guild.memberCount;
        totalChannels += guild.channels.cache.size;
        totalRoles += guild.roles.cache.size;
      });

      const embed = new EmbedBuilder()
        .setTitle('🤖 Bot Detailed Information')
        .setColor(0x00AE86)
        .addFields(
          // Bot info
          { name: 'Bot', value: `${client.user.tag} (${client.user.id})`, inline: false },
          { name: 'Uptime', value: `${Math.floor(uptimeSec / 3600)}h ${(Math.floor(uptimeSec / 60) % 60)}m ${uptimeSec % 60}s`, inline: true },
          { name: 'Ping', value: `${Math.round(client.ws.ping)}ms`, inline: true },
          { name: 'Servers', value: `${client.guilds.cache.size}`, inline: true },
          { name: 'Total Users', value: `${totalUsers}`, inline: true },
          { name: 'Total Channels', value: `${totalChannels}`, inline: true },
          { name: 'Total Roles', value: `${totalRoles}`, inline: true },

          // System info
          { name: 'Platform', value: `${os.type()} ${os.platform()} ${os.arch()}`, inline: true },
          { name: 'OS Release', value: `${os.release()}`, inline: true },
          { name: 'Host Name', value: `${os.hostname()}`, inline: true },
          { name: 'CPU', value: `${os.cpus()[0].model} (${os.cpus().length} cores)`, inline: true },
          { name: 'Memory', value: `Used: ${usedMem} MB\nTotal: ${totalMem} MB`, inline: true },
          { name: 'Node.js', value: `${process.version}`, inline: true },
          { name: 'Process Memory', value: `RSS: ${(process.memoryUsage().rss / 1024 / 1024).toFixed(2)} MB\nHeap Used: ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)} MB`, inline: true },
        )
        .setTimestamp()
        .setFooter({ text: '@Diyy4a' });

      await interaction.reply({ embeds: [embed] });
    } catch (err) {
      console.error('[info] error', err);
      try { await interaction.reply({ content: 'Failed to display info.', flags: 64 }); } catch {}
    }
  },
};
