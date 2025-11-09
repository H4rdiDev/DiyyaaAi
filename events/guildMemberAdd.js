const fs = require('fs');
const path = require('path');
const { EmbedBuilder } = require('discord.js');

module.exports = (client) => {
  const configPath = path.join(__dirname, '..', 'welcomeConfig.json');

  // DEFAULT WELCOME MESSAGE (used when guild has no custom message)
  const DEFAULT_WELCOME = 'Welcome {mention} to {guild}! You are member #{count}.';

  client.on('guildMemberAdd', async (member) => {
    try {
      if (!fs.existsSync(configPath)) return;
      const allCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const cfg = allCfg[member.guild.id];
      if (!cfg) return; // no config for this guild

      const replacements = {
        '{user}': member.user.username,
        '{mention}': `<@${member.id}>`,
        '{guild}': member.guild.name,
        '{count}': String(member.guild.memberCount)
      };

      const applyReplacements = (s) => {
        if (!s) return s;
        return Object.entries(replacements).reduce((acc, [k, v]) => acc.split(k).join(v), s);
      };

      // choose custom message if provided, otherwise default
      const description = applyReplacements(cfg.message || DEFAULT_WELCOME);
      const title = cfg.title ? applyReplacements(cfg.title) : 'Welcome!';
      const color = cfg.color ? parseInt(cfg.color, 16) : 0x57F287; // default green if hex string provided without 0x use parseInt('ff0000',16)
      const footerText = cfg.footer ? applyReplacements(cfg.footer) : `Member #${member.guild.memberCount}`;

      const avatar = member.user.displayAvatarURL({ dynamic: true, size: 256 });
      const embed = new EmbedBuilder()
        .setTitle(title)
        .setDescription(description)
        .setColor(color)
        .setThumbnail(avatar)
        .setAuthor({ name: member.user.tag, iconURL: avatar })
        .setFooter({ text: footerText })
        .setTimestamp();

      // Send to channel if configured
      if (cfg.channelId) {
        let channel = member.guild.channels.cache.get(cfg.channelId);
        if (!channel) {
          try { channel = await member.guild.channels.fetch(cfg.channelId); } catch {}
        }
        if (channel && typeof channel.send === 'function') {
          await channel.send({ embeds: [embed] }).catch(err => console.error('[welcome] send to channel failed:', err));
        }
      }

      // DM if configured (plain text or embed)
      if (cfg.dmMessage) {
        const dmText = applyReplacements(cfg.dmMessage);
        // prefer DM as embed if dmAsEmbed flag set
        if (cfg.dmAsEmbed) {
          const dmEmbed = new EmbedBuilder()
            .setDescription(dmText)
            .setColor(color)
            .setThumbnail(avatar)
            .setTimestamp();
          await member.send({ embeds: [dmEmbed] }).catch(() => {/* ignore dm fail */});
        } else {
          await member.send({ content: dmText }).catch(() => {/* ignore dm fail */});
        }
      }
    } catch (err) {
      console.error('[welcome] guildMemberAdd handler error:', err);
    }
  });
};