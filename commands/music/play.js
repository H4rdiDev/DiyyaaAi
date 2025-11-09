const { SlashCommandBuilder } = require('discord.js');
const musicPlayer = require('../../utils/musicPlayer');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription('Play a song from YouTube, Spotify, or search by name')
        .addStringOption(option =>
            option.setName('query')
                .setDescription('Song URL or search query')
                .setRequired(true)
        ),
    
    async execute(interaction) {
        await interaction.deferReply();
        
        try {
            const query = interaction.options.getString('query');
            
            // Play the song
            const playResult = await musicPlayer.play(interaction, query);
            const songInfo = playResult && playResult.first ? playResult.first : playResult; // backward safety
            
            // Get current queue to check if it's the first song
            const queue = musicPlayer.getQueue(interaction.guild.id);
            
            const sEmoji = '<:Spotify:1436624971961995264>';
            const yEmoji = '<:Youtube:1436625942079340584>';
            const platformEmoji = (url) => {
                if (!url) return '';
                const u = url.toLowerCase();
                if (u.includes('spotify.com')) return sEmoji;
                if (u.includes('youtube.com') || u.includes('youtu.be')) return yEmoji;
                return '';
            };

            let embed;
            if (playResult && playResult.type === 'playlist' && playResult.playlist) {
                const pl = playResult.playlist;
                embed = {
                    color: 0x00ff00,
                    title: pl.kind === 'album' ? '🎶 Album Added' : '🎶 Playlist Added',
                    description: `**[${pl.name}](${pl.url})**`,
                    fields: [
                        { name: pl.kind === 'album' ? 'Artist' : 'Creator', value: pl.owner || 'Unknown', inline: true },
                        { name: 'Tracks', value: String(pl.total || 0), inline: true },
                        { name: 'Starts With', value: `${platformEmoji(songInfo.url)} [${songInfo.title}](${songInfo.url})`, inline: false },
                        { name: 'Position in Queue', value: queue.length.toString(), inline: true }
                    ],
                    thumbnail: { url: pl.thumbnail || songInfo.thumbnail || 'https://via.placeholder.com/150' },
                    timestamp: new Date().toISOString()
                };
            } else {
                embed = {
                    color: 0x00ff00,
                    title: '🎵 Song Added to Queue',
                    description: `${platformEmoji(songInfo.url)} **[${songInfo.title}](${songInfo.url})**`,
                    fields: [
                        { name: 'Channel', value: songInfo.author || 'Unknown', inline: true },
                        { name: 'Duration', value: formatDuration(songInfo.duration) || 'Unknown', inline: true },
                        { name: 'Position in Queue', value: queue.length.toString(), inline: true }
                    ],
                    thumbnail: { url: songInfo.thumbnail || 'https://via.placeholder.com/150' },
                    timestamp: new Date().toISOString()
                };
            }
            
            // Reply without control buttons; controls live in /nowplaying and queue
            await interaction.editReply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Play command error:', error);
            
            const errorEmbed = {
                color: 0xff0000,
                title: '❌ Error',
                description: error.message || 'An error occurred while trying to play the song.',
                timestamp: new Date().toISOString()
            };
            
            await interaction.editReply({ embeds: [errorEmbed] });
        }
    }
};

/**
 * Format duration from seconds to MM:SS format
 */
function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return 'Unknown';
    
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}