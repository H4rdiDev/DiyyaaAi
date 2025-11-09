const { Events, PermissionsBitField } = require('discord.js');

module.exports = {
  name: Events.VoiceStateUpdate,
  /**
   * Fokus: memastikan BOT selalu dalam keadaan self-deafen tanpa perlu command.
   */
  async execute(oldState, newState) {
    try {
      // Hanya tangani perubahan voice state untuk BOT sendiri
      const isBot = newState.member?.id === newState.client.user.id;
      if (!isBot) return;

      // Jika bot baru join atau pindah channel
      const joinedOrMoved = newState.channelId && newState.channelId !== oldState.channelId;
      if (joinedOrMoved || !newState.selfDeaf) {
        // Upaya utama: set self-deaf jika method tersedia
        if (typeof newState.setSelfDeaf === 'function') {
          await newState.setSelfDeaf(true);
        } else {
          // Fallback: server-deafen jika diperlukan dan diizinkan
          const me = newState.guild.members.me;
          if (me && me.permissions.has(PermissionsBitField.Flags.DeafenMembers)) {
            await newState.setDeaf(true, 'Auto self-deafen for bot');
          }
        }
      }
    } catch (error) {
      console.error('Error enforcing bot self-deafen:', error);
    }
  },
};