const fs = require('fs');
const path = require('path');
const { EmbedBuilder } = require('discord.js');

module.exports = (client) => {
  const configPath = path.join(__dirname, '..', 'leaveConfig.json');

  // DEFAULT LEAVE MESSAGE
  const DEFAULT_LEAVE = '{user} has left {guild}. We now have {count} members.';

  client.on('guildMemberRemove', async (member) => {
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

      const description = applyReplacements(cfg.message || DEFAULT_LEAVE);
      const title = cfg.title ? applyReplacements(cfg.title) : 'Goodbye!';
      const color = cfg.color ? parseInt(cfg.color, 16) : 0xED4245;
      const footerText = cfg.footer ? applyReplacements(cfg.footer) : `Members: ${member.guild.memberCount}`;

      const avatar = member.user.displayAvatarURL({ dynamic: true, size: 256 });
      const embed = new EmbedBuilder()
        .setTitle(title)
        .setDescription(description)
        .setColor(color)
        .setThumbnail(avatar)
        .setAuthor({ name: member.user.tag, iconURL: avatar })
        .setFooter({ text: footerText })
        .setTimestamp();

      if (cfg.channelId) {
        let channel = member.guild.channels.cache.get(cfg.channelId);
        if (!channel) {
          try { channel = await member.guild.channels.fetch(cfg.channelId); } catch {}
        }
        if (channel && typeof channel.send === 'function') {
          await channel.send({ embeds: [embed] }).catch(err => console.error('[leave] send to channel failed:', err));
        }
      }
    } catch (err) {
      console.error('[leave] guildMemberRemove handler error:', err);
    }
  });
};