const { SlashCommandBuilder } = require('discord.js');
const musicPlayer = require('../../utils/musicPlayer');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('volume')
        .setDescription('Set the volume of the music player')
        .addIntegerOption(option =>
            option.setName('level')
                .setDescription('Volume level (1-100)')
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(100)
        ),
    
    async execute(interaction) {
        try {
            const guildId = interaction.guild.id;
            const volumeOption = interaction.options.getInteger('level');
            
            // If no volume specified, show current volume
            if (!volumeOption) {
                const currentVolume = musicPlayer.getVolume(guildId);
                
                return interaction.reply({
                    embeds: [{
                        color: 0x00aaff,
                        title: '🔊 Current Volume',
                        description: `The current volume is **${currentVolume}%**`,
                        fields: [
                            {
                                name: 'Volume Bar',
                                value: createVolumeBar(currentVolume),
                                inline: false
                            }
                        ],
                        timestamp: new Date().toISOString()
                    }],
                    ephemeral: true
                });
            }
            
            // Check if music is playing
            const queue = musicPlayer.getQueue(guildId);
            if (queue.length === 0) {
                return interaction.reply({
                    embeds: [{
                        color: 0xffaa00,
                        title: '⚠️ No Music Playing',
                        description: 'There is no music currently playing. The volume will be set for future playback.',
                        timestamp: new Date().toISOString()
                    }],
                    ephemeral: true
                });
            }
            
            // Set new volume
            const newVolume = musicPlayer.setVolume(guildId, volumeOption);
            
            const embed = {
                color: 0x00ff00,
                title: '🔊 Volume Updated',
                description: `Volume has been set to **${newVolume}%**`,
                fields: [
                    {
                        name: 'Volume Bar',
                        value: createVolumeBar(newVolume),
                        inline: false
                    }
                ],
                timestamp: new Date().toISOString()
            };
            
            await interaction.reply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Volume command error:', error);
            
            await interaction.reply({
                embeds: [{
                    color: 0xff0000,
                    title: '❌ Error',
                    description: error.message || 'Failed to set volume.',
                    timestamp: new Date().toISOString()
                }],
                ephemeral: true
            });
        }
    }
};

/**
 * Create a visual volume bar
 */
function createVolumeBar(volume) {
    const filledBlocks = Math.round(volume / 10);
    const emptyBlocks = 10 - filledBlocks;
    
    const filled = '█'.repeat(filledBlocks);
    const empty = '░'.repeat(emptyBlocks);
    
    return `${filled}${empty} ${volume}%`;
}