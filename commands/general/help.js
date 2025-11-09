const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

function readCommandFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const fullPath = path.join(dir, e.name);
    if (e.isDirectory()) {
      files.push(...readCommandFiles(fullPath));
    } else if (e.isFile() && e.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }
  return files;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Show all available commands grouped by category'),

  async execute(interaction) {
    try {
      const commandsRoot = path.join(__dirname, '..'); // commands folder
      const files = readCommandFiles(commandsRoot);

      const categories = {};

      for (const file of files) {
        try {
          // clear cache to always get fresh module
          delete require.cache[require.resolve(file)];
          const cmdModule = require(file);
          const cmdData = cmdModule && cmdModule.data;
          if (!cmdData) continue;

          const name = cmdData.name || (cmdData.toJSON && cmdData.toJSON().name) || path.basename(file, '.js');
          const description =
            cmdData.description || (cmdData.toJSON && cmdData.toJSON().description) || 'No description';

          const category = path.basename(path.dirname(file)) || 'General';
          if (!categories[category]) categories[category] = [];
          categories[category].push(`\`/${name}\` — ${description}`);
        } catch (e) {
          console.error('[help] Failed to load command file', file, e);
        }
      }

      const embed = new EmbedBuilder()
        .setTitle('Help — Available Commands')
        .setColor(0x5865f2)
        .setTimestamp()
        .setDescription(
          'Here is a list of available commands, grouped by category. Use `/command` to run a command.'
        )
        .setFooter({ text: '@Diyy4a' });

      for (const [category, commands] of Object.entries(categories)) {
        embed.addFields({
          name: category.charAt(0).toUpperCase() + category.slice(1),
          value: commands.join('\n'),
          inline: false,
        });
      }

      await interaction.reply({ embeds: [embed], flags: 64 });
    } catch (err) {
      console.error('[help] Error displaying help:', err);
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content: 'Failed to display help.' });
        } else {
          await interaction.reply({ content: 'Failed to display help.', flags: 64 });
        }
      } catch (e) {
        console.error('[help] Failed to notify user:', e);
      }
    }
  },
};
