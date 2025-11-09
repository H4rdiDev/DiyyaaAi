const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const http = require('http');
const https = require('https');
const { URL } = require('url');

function fetchHtml(targetUrl, timeout = 7000) {
  return new Promise((resolve, reject) => {
    try {
      const urlObj = new URL(targetUrl);
      const lib = urlObj.protocol === 'https:' ? https : http;
      const req = lib.get(
        targetUrl,
        { headers: { 'User-Agent': 'Mozilla/5.0 (DiscordBot)' } },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            // follow redirect
            const next = new URL(res.headers.location, urlObj).toString();
            res.destroy();
            return resolve(fetchHtml(next, timeout));
          }
          if (res.statusCode !== 200) {
            res.resume();
            return reject(new Error('HTTP status ' + res.statusCode));
          }
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (raw += chunk));
          res.on('end', () => resolve(raw));
        }
      );
      req.on('error', reject);
      req.setTimeout(timeout, () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });
    } catch (err) {
      reject(err);
    }
  });
}

function parseMeta(html, baseUrl) {
  const meta = {};
  const get = (regex) => {
    const m = html.match(regex);
    return m ? m[1].trim() : null;
  };

  // Open Graph / Twitter / fallback <title>
  meta.title =
    get(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
    get(/<meta[^>]+name=["']twitter:title["'][^>]*content=["']([^"']+)["']/i) ||
    get(/<title[^>]*>([^<]+)<\/title>/i);

  meta.description =
    get(/<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']+)["']/i) ||
    get(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']+)["']/i) ||
    get(/<meta[^>]+name=["']twitter:description["'][^>]*content=["']([^"']+)["']/i);

  let img =
    get(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
    get(/<meta[^>]+name=["']twitter:image["'][^>]*content=["']([^"']+)["']/i);

  if (img) {
    try {
      const u = new URL(img, baseUrl);
      img = u.toString();
    } catch {
      // leave as-is
    }
  }
  meta.image = img || null;

  meta.site = get(/<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']+)["']/i);

  return meta;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('donate')
    .setDescription('Support the project — donate via Sociabuzz'),

  async execute(interaction) {
    const url = 'https://sociabuzz.com/diyy4a/';
    try {
      await interaction.deferReply(); // quick acknowledgment

      let html;
      try {
        html = await fetchHtml(url);
      } catch (err) {
        console.warn('[donate] fetch failed, sending fallback embed:', err.message);
      }

      let meta = {};
      if (html) {
        try {
          meta = parseMeta(html, url);
        } catch (e) {
          console.warn('[donate] parse meta failed', e);
        }
      }

      const title = meta.title || 'Support diyy4a';
      const description =
        meta.description ||
        'If you like this project, you can support development via Sociabuzz. Thank you for your support!';
      const image = meta.image || null;

      const embed = new EmbedBuilder()
        .setTitle(title)
        .setURL(url)
        .setDescription(description)
        .setColor(0xffa500)
        .setTimestamp()
        .setFooter({ text: '@Diyy4a' });

      if (image) embed.setImage(image);
      if (meta.site) embed.setFooter({ text: meta.site });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Donate via Sociabuzz')
          .setStyle(ButtonStyle.Link)
          .setURL(url)
      );

      await interaction.editReply({ embeds: [embed], components: [row] });
    } catch (err) {
      console.error('[donate] error:', err);
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content: 'Failed to display donation link.' });
        } else {
          await interaction.reply({ content: 'Failed to display donation link.' });
        }
      } catch (e) {
        console.error('[donate] notify user failed:', e);
      }
    }
  },
};
