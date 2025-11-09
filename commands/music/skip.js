const { SlashCommandBuilder } = require('discord.js');
const musicPlayer = require('../../utils/musicPlayer');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('skip')
        .setDescription('Skip the current song'),
    
    async execute(interaction) {
        try {
            const guildId = interaction.guild.id;
            const queue = musicPlayer.getQueue(guildId);
            const currentIndex = musicPlayer.getCurrentIndex(guildId);
            
            if (queue.length === 0) {
                return interaction.reply({
                    embeds: [{
                        color: 0xff0000,
                        title: '❌ No Music Playing',
                        description: 'There is no music currently playing to skip.',
                        timestamp: new Date().toISOString()
                    }],
                    ephemeral: true
                });
            }
            
            // Get current song before skipping
            const currentSong = queue[currentIndex];
            
            // Skip the song
            musicPlayer.skip(guildId);
            
            const remaining = Math.max(queue.length - (currentIndex + 1), 0);
            const embed = {
                color: 0x00ff00,
                title: '⏭️ Song Skipped',
                description: `Skipped: **${currentSong.title}**`,
                footer: {
                    text: remaining > 0 ? `${remaining} songs remaining in queue` : 'Queue is now empty'
                },
                timestamp: new Date().toISOString()
            };
            
            await interaction.reply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Skip command error:', error);
            
            await interaction.reply({
                embeds: [{
                    color: 0xff0000,
                    title: '❌ Error',
                    description: error.message || 'Failed to skip the song.',
                    timestamp: new Date().toISOString()
                }],
                ephemeral: true
            });
        }
    }
};