const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Shows bot and API latency with emoji indicator'),
  async execute(interaction) {
    await interaction.reply({ content: '⏱️...' });
    const sent = await interaction.fetchReply();

    const latency = sent.createdTimestamp - interaction.createdTimestamp;
    const apiLatency = interaction.client.ws.ping;

    // Custom emoji ID dari server kamu
    const emoji = {
      green: '<:greenping:1260618040068800564>',
      yellow: '<:yellowping:1260618182897565798>',
      red: '<:redping:1260618256465530980>'
    };

    // Fungsi pemilihan emoji
    const getPingEmoji = (value) => {
      if (value < 100) return emoji.green;
      if (value < 200) return emoji.yellow;
      return emoji.red;
    };

    const latencyEmoji = getPingEmoji(latency);
    const apiLatencyEmoji = getPingEmoji(apiLatency);

    // Embed color mengikuti message latency
    let embedColor;
    if (latency < 100) embedColor = 0x43b581;
    else if (latency < 200) embedColor = 0xffaa1d;
    else embedColor = 0xf04747;

    const embed = new EmbedBuilder()
      .setColor(embedColor)
      .setTitle('Bot Latency')
      .addFields(
        { name: 'Message Latency', value: `${latencyEmoji} ${latency} ms`, inline: true },
        { name: 'API Latency', value: `${apiLatencyEmoji} ${apiLatency} ms`, inline: true }
      )
      .setTimestamp()
      .setFooter({ text: '@Diyy4a' });

    await interaction.editReply({ content: '', embeds: [embed] });
  },
};
