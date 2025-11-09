const { SlashCommandBuilder } = require('discord.js');
const musicPlayer = require('../../utils/musicPlayer');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('stop')
        .setDescription('Stop playing music and clear the queue'),
    
    async execute(interaction) {
        try {
            const guildId = interaction.guild.id;
            const queue = musicPlayer.getQueue(guildId);
            
            if (queue.length === 0) {
                return interaction.reply({
                    embeds: [{
                        color: 0xff0000,
                        title: '❌ No Music Playing',
                        description: 'There is no music currently playing.',
                        timestamp: new Date().toISOString()
                    }],
                    ephemeral: true
                });
            }
            
            // Stop music and clear queue
            musicPlayer.stop(guildId);
            
            const embed = {
                color: 0x00ff00,
                title: '⏹️ Music Stopped',
                description: 'Music has been stopped and the queue has been cleared.',
                timestamp: new Date().toISOString()
            };
            
            await interaction.reply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Stop command error:', error);
            
            await interaction.reply({
                embeds: [{
                    color: 0xff0000,
                    title: '❌ Error',
                    description: error.message || 'Failed to stop the music.',
                    timestamp: new Date().toISOString()
                }],
                ephemeral: true
            });
        }
    }
};