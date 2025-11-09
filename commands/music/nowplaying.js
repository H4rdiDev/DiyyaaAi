const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const musicPlayer = require('../../utils/musicPlayer');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('nowplaying')
        .setDescription('Show information about the currently playing song'),
    
    async execute(interaction) {
        try {
            const guildId = interaction.guild.id;
            const queue = musicPlayer.getQueue(guildId);
            const currentIndex = musicPlayer.getCurrentIndex(guildId);
            
            if (queue.length === 0) {
                return interaction.reply({
                    embeds: [{
                        color: 0xffaa00,
                        title: '❌ No Music Playing',
                        description: 'There is no music currently playing.',
                        timestamp: new Date().toISOString()
                    }],
                    ephemeral: true
                });
            }
            
            const currentSong = queue[currentIndex];
            const volume = musicPlayer.getVolume(guildId);
            
            const sEmoji = '<:Spotify:1436624971961995264>';
            const yEmoji = '<:Youtube:1436625942079340584>';
            const platformEmoji = (url) => {
                if (!url) return '';
                const u = url.toLowerCase();
                if (u.includes('spotify.com')) return sEmoji;
                if (u.includes('youtube.com') || u.includes('youtu.be')) return yEmoji;
                return '';
            };

            const embed = {
                color: 0x00ff00,
                title: '🎵 Now Playing',
                description: `${platformEmoji(currentSong.url)} **[${currentSong.title}](${currentSong.url})**`,
                fields: [
                    {
                        name: 'Artist',
                        value: currentSong.author || 'Unknown',
                        inline: true
                    },
                    {
                        name: 'Duration',
                        value: formatDuration(currentSong.duration) || 'Unknown',
                        inline: true
                    },
                    {
                        name: 'Volume',
                        value: `${volume}%`,
                        inline: true
                    },
                    {
                        name: 'Queue Position',
                        value: `${currentIndex + 1} of ${queue.length} songs`,
                        inline: true
                    }
                ],
                thumbnail: {
                    url: currentSong.thumbnail || 'https://via.placeholder.com/150'
                },
                footer: {
                    text: `Requested by ${interaction.user.tag}`
                },
                timestamp: new Date().toISOString()
            };

            // Hapus field playlist/creator/tracks sesuai permintaan

            // Stream Link removed per request; do not include direct URLs
            
            const controlsRow1 = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('music-prev').setLabel('Prev').setStyle(ButtonStyle.Secondary).setEmoji('⏮️').setDisabled(currentIndex === 0),
                new ButtonBuilder().setCustomId('music-toggle').setLabel('Play/Pause').setStyle(ButtonStyle.Success).setEmoji('⏯️'),
                new ButtonBuilder().setCustomId('music-next').setLabel('Next').setStyle(ButtonStyle.Primary).setEmoji('⏭️')
            );
            const controlsRow2 = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('music-vol-down').setLabel('Vol -').setStyle(ButtonStyle.Secondary).setEmoji('🔉'),
                new ButtonBuilder().setCustomId('music-vol-up').setLabel('Vol +').setStyle(ButtonStyle.Secondary).setEmoji('🔊'),
                new ButtonBuilder().setCustomId('music-queue').setLabel('Queue').setStyle(ButtonStyle.Secondary).setEmoji('📋')
            );

            await interaction.reply({ embeds: [embed], components: [controlsRow1, controlsRow2] });
            
        } catch (error) {
            console.error('Nowplaying command error:', error);
            
            await interaction.reply({
                embeds: [{
                    color: 0xff0000,
                    title: '❌ Error',
                    description: error.message || 'Failed to get current song information.',
                    timestamp: new Date().toISOString()
                }],
                ephemeral: true
            });
        }
    }
};

/**
 * Format duration from seconds to MM:SS format
 */
function formatDuration(seconds) {
    if (!seconds || isNaN(seconds) || seconds <= 0) return '0:00';
    
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}