const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const fs = require('fs');
const path = require('path');

// relative path: current file is in commands/setup -> go two levels up to project root
const configPath = path.join(__dirname, '..', '..', 'verifyConfig.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setupverify')
    .setDescription('Setup the verification system (channel & roles)')
    .addChannelOption(option =>
      option
        .setName('channel')
        .setDescription('Channel where the verification message will be sent')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addRoleOption(option =>
      option
        .setName('addrole')
        .setDescription('Role to be added after verification')
        .setRequired(true)
    )
    .addRoleOption(option =>
      option
        .setName('removerole')
        .setDescription('Role to be removed after verification')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    console.log('[setupverify] invoked by', interaction.user?.tag || interaction.user?.id);

    // Reply immediately so Discord doesn’t show “is thinking...”
    try {
      await interaction.reply({ content: 'Setting up verification... Please wait.', flags: 64 });
    } catch (err) {
      console.error('[setupverify] initial reply failed:', err);
      try {
        await interaction.deferReply({ flags: 64 });
      } catch (e) {
        console.error('[setupverify] defer fallback failed:', e);
      }
    }

    let finalContent = 'Verification system set up successfully!';
    try {
      if (!interaction.guild) {
        finalContent = 'This command must be used inside a server (guild).';
        return;
      }

      const channel = interaction.options.getChannel('channel');
      const addRole = interaction.options.getRole('addrole');
      const removeRole = interaction.options.getRole('removerole');

      // Load existing configs or create empty object
      let configs = {};
      if (fs.existsSync(configPath)) {
        try {
          configs = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        } catch (err) {
          console.error('[setupverify] Failed to read existing config, starting fresh:', err);
        }
      }

      // Save/update this guild's config
      configs[interaction.guild.id] = {
        channelId: channel.id,
        addRoleId: addRole.id,
        removeRoleId: removeRole ? removeRole.id : null,
      };

      try {
        fs.writeFileSync(configPath, JSON.stringify(configs, null, 2), 'utf8');
        console.log('[setupverify] Config saved for guild', interaction.guild.id);
      } catch (err) {
        console.error('[setupverify] Failed to write config:', err);
        finalContent = 'Failed to save configuration. Check bot logs.';
        return;
      }

      // Build embed + button
      const embed = new EmbedBuilder()
        .setColor(0x43b581)
        .setTitle('Server Verification')
        .setDescription('Click the button below to verify yourself and unlock all server features.');

      const button = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('custom-verify-btn')
          .setLabel('Verify')
          .setStyle(ButtonStyle.Primary)
      );

      try {
        await channel.send({ embeds: [embed], components: [button] });
        console.log('[setupverify] Verification message sent to', channel.id);
      } catch (err) {
        console.error('[setupverify] Failed to send message to channel:', err);
        finalContent =
          'Failed to send verification message. Make sure the bot has permission to Send Messages and Embed Links.';
        return;
      }
    } catch (err) {
      console.error('[setupverify] Unhandled error:', err);
      finalContent = 'An error occurred during setup. Check bot logs.';
    } finally {
      // Update the initial reply
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content: finalContent, flags: 64 });
          console.log('[setupverify] editReply sent');
        } else {
          await interaction.reply({ content: finalContent, flags: 64 });
          console.log('[setupverify] reply sent (fallback)');
        }
      } catch (e) {
        console.error('[setupverify] Failed to send feedback to interaction:', e);
      }
    }
  },
};
