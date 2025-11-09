const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const musicPlayer = require('../../utils/musicPlayer');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('queue')
        .setDescription('Show the current music queue'),
    
    async execute(interaction) {
        try {
            const guildId = interaction.guild.id;
            const queue = musicPlayer.getQueue(guildId);
            const currentIndex = musicPlayer.getCurrentIndex(guildId);
            
            if (queue.length === 0) {
                return interaction.reply({
                    embeds: [{
                        color: 0xffaa00,
                        title: '📄 Empty Queue',
                        description: 'The music queue is currently empty. Use `/play` to add some songs!',
                        timestamp: new Date().toISOString()
                    }],
                    ephemeral: true
                });
            }
            
            // Pagination settings
            const maxSongsToShow = 10; // page size
            let page = 0;
            const totalPages = Math.ceil(queue.length / maxSongsToShow);

            // Build queue description for a given page
            const buildDescription = (page) => {
                let description = '';
                const start = page * maxSongsToShow;
                const end = Math.min(start + maxSongsToShow, queue.length);
                const sEmoji = '<:Spotify:1436624971961995264>';
                const yEmoji = '<:Youtube:1436625942079340584>';
                const platformEmoji = (url) => {
                    if (!url) return '';
                    const u = url.toLowerCase();
                    if (u.includes('spotify.com')) return sEmoji;
                    if (u.includes('youtube.com') || u.includes('youtu.be')) return yEmoji;
                    return '';
                };
                for (let i = start; i < end; i++) {
                    const song = queue[i];
                    const status = i === currentIndex ? '🎵 **Now Playing:**\n' : '';
                    const duration = formatDuration(song.duration);
                    const icon = platformEmoji(song.url);
                    description += `${status}\`${i + 1}.\` ${icon} [${song.title}](${song.url}) \`[${duration}]\`\n`;
                }
                if (queue.length > end) {
                    description += `\n*... and ${queue.length - end} more songs*\n`;
                }
                return description;
            };
            
            const totalDuration = queue.reduce((total, song) => {
                return total + (parseDuration(song.duration) || 0);
            }, 0);
            
            const embed = {
                color: 0x00aaff,
                title: '📋 Music Queue',
                description: buildDescription(page),
                fields: [
                    {
                        name: 'Queue Stats',
                        value: `**Total Songs:** ${queue.length}\n**Total Duration:** ${formatDuration(totalDuration)}\n**Current Position:** ${currentIndex + 1} / ${queue.length}\n**Page:** ${page + 1} / ${totalPages}`,
                        inline: true
                    },
                    {
                        name: 'Volume',
                        value: `${musicPlayer.getVolume(guildId)}%`,
                        inline: true
                    }
                ],
                footer: {
                    text: 'Use /play to add more songs!'
                },
                timestamp: new Date().toISOString()
            };

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('queue-prev')
                    .setLabel('Prev')
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji('⏮️')
                    .setDisabled(page === 0),
                new ButtonBuilder()
                    .setCustomId('queue-next')
                    .setLabel('Next')
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji('⏭️')
                    .setDisabled(page >= totalPages - 1)
            );

            const message = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });

            // Collector for pagination buttons (limit to the requester)
            const filter = (i) => i.user.id === interaction.user.id && i.customId.startsWith('queue-');
            const collector = message.createMessageComponentCollector({ filter, time: 120000 });

            collector.on('collect', async (i) => {
                try {
                    if (i.customId === 'queue-prev' && page > 0) page--;
                    if (i.customId === 'queue-next' && page < totalPages - 1) page++;

                    embed.description = buildDescription(page);
                    embed.fields = [
                        {
                            name: 'Queue Stats',
                            value: `**Total Songs:** ${queue.length}\n**Total Duration:** ${formatDuration(totalDuration)}\n**Current Position:** ${currentIndex + 1} / ${queue.length}\n**Page:** ${page + 1} / ${totalPages}`,
                            inline: true
                        },
                        {
                            name: 'Volume',
                            value: `${musicPlayer.getVolume(guildId)}%`,
                            inline: true
                        }
                    ];

                    const updatedRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('queue-prev').setLabel('Prev').setStyle(ButtonStyle.Secondary).setEmoji('⏮️').setDisabled(page === 0),
                        new ButtonBuilder().setCustomId('queue-next').setLabel('Next').setStyle(ButtonStyle.Primary).setEmoji('⏭️').setDisabled(page >= totalPages - 1)
                    );

                    await i.update({ embeds: [embed], components: [updatedRow] });
                } catch (err) {
                    console.error('Queue pagination error:', err);
                }
            });

            collector.on('end', async () => {
                try {
                    // Disable buttons after timeout
                    const disabledRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('queue-prev').setLabel('Prev').setStyle(ButtonStyle.Secondary).setEmoji('⏮️').setDisabled(true),
                        new ButtonBuilder().setCustomId('queue-next').setLabel('Next').setStyle(ButtonStyle.Primary).setEmoji('⏭️').setDisabled(true)
                    );
                    await message.edit({ components: [disabledRow] });
                } catch {}
            });
            
        } catch (error) {
            console.error('Queue command error:', error);
            
            await interaction.reply({
                embeds: [{
                    color: 0xff0000,
                    title: '❌ Error',
                    description: error.message || 'Failed to display the queue.',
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

/**
 * Parse duration string (MM:SS or HH:MM:SS) to seconds
 */
function parseDuration(duration) {
    if (!duration) return 0;
    
    if (typeof duration === 'number') return duration;
    
    const parts = duration.split(':').map(Number);
    if (parts.length === 2) {
        return parts[0] * 60 + parts[1];
    } else if (parts.length === 3) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    
    return 0;
}