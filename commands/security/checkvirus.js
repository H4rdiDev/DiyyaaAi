const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const axios = require('axios');
const FormData = require('form-data');
const crypto = require('crypto');

const VT_API_KEY = process.env.VT_API_KEY;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('checkvirus')
    .setDescription('Scan a file with VirusTotal (public result)')
    .addAttachmentOption(opt => opt
      .setName('file')
      .setDescription('File to scan (attachment)')
      .setRequired(true)
    ),
  async execute(interaction) {
    if (!VT_API_KEY) return interaction.reply({ content: 'VirusTotal API key not configured (VT_API_KEY).' });

    const attachment = interaction.options.getAttachment('file');
    if (!attachment) return interaction.reply({ content: 'No file provided.' });

    await interaction.deferReply(); // public

    try {
      // download file as buffer
      const fileResp = await axios.get(attachment.url, { responseType: 'arraybuffer' });
      const buffer = Buffer.from(fileResp.data);

      // compute sha256 first
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

      // try to get existing report by hash
      let report = null;
      try {
        const r = await axios.get(`https://www.virustotal.com/api/v3/files/${sha256}`, {
          headers: { 'x-apikey': VT_API_KEY },
        });
        report = r?.data?.data?.attributes;
      } catch (err) {
        if (err.response && err.response.status !== 404) throw err;
      }

      // upload only if no existing report
      if (!report) {
        const form = new FormData();
        form.append('file', buffer, { filename: attachment.name || 'upload' });

        try {
          await axios.post('https://www.virustotal.com/api/v3/files', form, {
            headers: {
              'x-apikey': VT_API_KEY,
              ...form.getHeaders(),
            },
            maxBodyLength: Infinity,
          });
        } catch (err) {
          // 409 Conflict => file already known, continue to fetch by sha256
          if (!(err.response && err.response.status === 409)) throw err;
        }

        // poll for report by sha256
        const maxAttempts = 12;
        for (let i = 0; i < maxAttempts; i++) {
          try {
            const r2 = await axios.get(`https://www.virustotal.com/api/v3/files/${sha256}`, {
              headers: { 'x-apikey': VT_API_KEY },
            });
            if (r2?.data?.data?.attributes) {
              report = r2.data.data.attributes;
              break;
            }
          } catch (e) {
            // ignore 404 and retry
          }
          await new Promise(res => setTimeout(res, 2000));
        }
      }

      if (!report) return interaction.editReply({ content: 'Failed to obtain VirusTotal report (timeout).' });

      const stats = report.last_analysis_stats || {};
      const results = report.last_analysis_results || {};
      const detections = Object.entries(results)
        .filter(([, v]) => v.category && v.category !== 'undetected')
        .map(([engine, v]) => ({ engine, category: v.category, result: v.result }))
        .slice(0, 10);

      const embed = new EmbedBuilder()
        .setTitle('VirusTotal — Scan Result')
        .setDescription(`File: **${attachment.name || 'uploaded file'}**`)
        .addFields(
          { name: 'Malicious', value: String(stats.malicious || 0), inline: true },
          { name: 'Suspicious', value: String(stats.suspicious || 0), inline: true },
          { name: 'Undetected', value: String(stats.undetected || 0), inline: true },
          { name: 'Timeouts', value: String(stats.timeout || 0), inline: true },
        )
        .setColor(stats.malicious && stats.malicious > 0 ? 0xED4245 : 0x57F287)
        .setTimestamp()
        .setFooter({ text: '@Diyy4a' });

      if (detections.length) {
        embed.addFields({ name: 'Detections (sample)', value: detections.map(d => `• **${d.engine}** — ${d.result} (${d.category})`).join('\n') });
      } else {
        embed.addFields({ name: 'Detections', value: 'No engines detected threats (or none reported).' });
      }

      const hashes = [];
      if (report.md5) hashes.push(`MD5: \`${report.md5}\``);
      if (report.sha1) hashes.push(`SHA1: \`${report.sha1}\``);
      if (report.sha256) hashes.push(`SHA256: \`${report.sha256}\``);
      if (hashes.length) embed.addFields({ name: 'Hashes', value: hashes.join('\n') });

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error('[checkvirus] error', err);
      try { await interaction.editReply({ content: 'An error occurred while scanning the file. Check bot logs.' }); } catch {}
    }
  }
};