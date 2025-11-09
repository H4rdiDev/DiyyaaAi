const { createAudioPlayer, createAudioResource, joinVoiceChannel, AudioPlayerStatus, VoiceConnectionStatus, getVoiceConnection, entersState } = require('@discordjs/voice');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const ytdl = require('ytdl-core');
const ytsr = require('ytsr');
const playdl = require('play-dl');
const axios = require('axios');

// Note: Hindari caching stream audio ke memori untuk mencegah lonjakan RAM.

// Helper: force thumbnail to 1:1 by proxying through images.weserv.nl
function toSquareThumbnail(url, size = 256) {
    if (!url) return null;
    try {
        const stripped = url.replace(/^https?:\/\//, '');
        return `https://images.weserv.nl/?url=${encodeURIComponent(stripped)}&w=${size}&h=${size}&fit=cover&output=webp`;
    } catch (e) {
        return url;
    }
}

class MusicPlayer {
    constructor() {
        this.queue = new Map();
        this.connections = new Map();
        this.players = new Map();
        this.volume = new Map();
        this.textChannels = new Map();
        this.playSession = new Map();
        this.skipInProgress = new Map();
        this.currentIndex = new Map();
        this.nowPlayingMessageId = new Map();
        // Prefetch direct stream link per guild to reduce switching delay
        this.prefetchLinks = new Map(); // guildId -> { url, directUrl, expiresAt }
        // Cache token Spotify (Client Credentials)
        this.spotifyToken = null;
        this.spotifyTokenExpiresAt = 0;
    }

    /**
     * Get or create guild-specific data
     */
    getGuildData(guildId) {
        if (!this.queue.has(guildId)) {
            this.queue.set(guildId, []);
            this.volume.set(guildId, 50); // Default volume 50%
            this.currentIndex.set(guildId, 0);
        }
        return {
            queue: this.queue.get(guildId),
            volume: this.volume.get(guildId),
            index: this.currentIndex.get(guildId)
        };
    }

    /**
     * Join voice channel
     */
    async joinChannel(interaction) {
        const member = interaction.member;
        const voiceChannel = member.voice.channel;
        
        if (!voiceChannel) {
            throw new Error('You need to be in a voice channel to use this command!');
        }

        const guildId = interaction.guild.id;
        
        // Check if already connected
        const existingConnection = getVoiceConnection(guildId);
        if (existingConnection) {
            return existingConnection;
        }

        try {
            const connection = joinVoiceChannel({
                channelId: voiceChannel.id,
                guildId: guildId,
                adapterCreator: interaction.guild.voiceAdapterCreator,
                selfDeaf: true,
                selfMute: false,
                // Disable DAVE protocol to avoid dependency issues
                group: undefined,
            });

            this.connections.set(guildId, connection);
            // Remember last text channel for notifications
            if (interaction.channel) {
                this.textChannels.set(guildId, interaction.channel);
            }
            
            // Handle connection state changes with error handling
            connection.on(VoiceConnectionStatus.Disconnected, async () => {
                try {
                    await Promise.race([
                        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
                        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
                    ]);
                } catch (error) {
                    console.log('Connection lost, cleaning up:', error.message);
                    connection.destroy();
                    this.cleanup(guildId);
                }
            });

            connection.on(VoiceConnectionStatus.Destroyed, () => {
                this.cleanup(guildId);
            });

            // Handle potential DAVE protocol errors
            connection.on('error', (error) => {
                console.log('Voice connection error:', error.message);
                if (error.message.includes('DAVE protocol')) {
                    console.log('DAVE protocol error detected, attempting to reconnect...');
                    connection.destroy();
                    this.cleanup(guildId);
                }
            });

            return connection;
        } catch (error) {
            throw new Error(`Failed to join voice channel: ${error.message}`);
        }
    }

    /**
     * Search for songs or get info from URL - Enhanced version with @zulproject/ytdl as primary
     */
    async searchSong(query) {
        // --- Spotify playlist/album expansion helpers ---
        const getSpotifyToken = async () => {
            try {
                const now = Date.now();
                if (this.spotifyToken && now < (this.spotifyTokenExpiresAt - 60000)) {
                    return this.spotifyToken;
                }
                const clientId = process.env.SPOTIFY_CLIENT_ID;
                const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
                if (!clientId || !clientSecret) {
                    throw new Error('Missing SPOTIFY_CLIENT_ID/SECRET');
                }
                const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
                const resp = await axios.post(
                    'https://accounts.spotify.com/api/token',
                    'grant_type=client_credentials',
                    {
                        headers: {
                            'Content-Type': 'application/x-www-form-urlencoded',
                            'Authorization': `Basic ${basic}`
                        }
                    }
                );
                const token = resp.data?.access_token;
                const expiresIn = resp.data?.expires_in || 3600;
                this.spotifyToken = token;
                this.spotifyTokenExpiresAt = Date.now() + (expiresIn * 1000);
                return token;
            } catch (err) {
                console.log('Spotify token fetch failed:', err.message);
                return null;
            }
        };

        // Expand Spotify playlist to list of track URLs (and collect metadata)
        if (query.includes('spotify.com/playlist/')) {
            try {
                const token = await getSpotifyToken();
                if (!token) throw new Error('Spotify token unavailable');
                const pid = query.match(/playlist\/([A-Za-z0-9]+)/)?.[1];
                if (!pid) throw new Error('Invalid Spotify playlist URL');

                let tracks = [];
                let next = `https://api.spotify.com/v1/playlists/${pid}/tracks?limit=100`;
                const headers = { Authorization: `Bearer ${token}` };
                const albumImageCache = new Map();

                // Fetch playlist metadata (name, owner, images, url)
                let playlistMeta = { name: 'Unknown Playlist', owner: 'Unknown', url: query, thumbnail: null, total: 0, kind: 'playlist' };
                try {
                    const p = await axios.get(`https://api.spotify.com/v1/playlists/${pid}`, { headers });
                    const pname = p.data?.name || 'Spotify Playlist';
                    const powner = p.data?.owner?.display_name || p.data?.owner?.id || 'Unknown';
                    const pimages = p.data?.images || [];
                    const pthumb = pimages.sort((x, y) => (y?.width || 0) - (x?.width || 0))[0]?.url || null;
                    const purl = p.data?.external_urls?.spotify || query;
                    playlistMeta = { name: pname, owner: powner, url: purl, thumbnail: toSquareThumbnail(pthumb), total: 0, kind: 'playlist' };
                } catch {}

                while (next) {
                    const r = await axios.get(next, { headers });
                    const items = r.data?.items || [];
                    for (const it of items) {
                        const t = it.track;
                        if (!t || !t.external_urls?.spotify) continue;
                        const url = t.external_urls.spotify;
                        const title = t.name;
                        const authors = Array.isArray(t.artists) ? t.artists.map(a => a.name).join(', ') : 'Unknown';
                        const durationSec = Math.round(((t.duration_ms || 0) / 1000));
                        let thumb = null;
                        const albumId = t.album?.id;
                        if (albumId) {
                            let cached = albumImageCache.get(albumId);
                            if (!cached) {
                                try {
                                    const a = await axios.get(`https://api.spotify.com/v1/albums/${albumId}`, { headers });
                                    const images = a.data?.images || [];
                                    cached = images.sort((x, y) => (y?.width || 0) - (x?.width || 0))[0]?.url || null;
                                    albumImageCache.set(albumId, cached);
                                } catch {}
                            }
                            thumb = cached;
                        }
                        tracks.push({
                            platform: 'spotify',
                            title,
                            url,
                            duration: durationSec,
                            thumbnail: toSquareThumbnail(thumb),
                            author: authors
                        });
                    }
                    next = r.data?.next || null;
                }

                if (tracks.length === 0) throw new Error('Playlist kosong atau tidak dapat diakses');
                playlistMeta.total = tracks.length;
                return { type: 'playlist', items: tracks, playlist: playlistMeta };
            } catch (err) {
                console.log('Spotify playlist expansion failed:', err.message);
                throw new Error('Gagal mengambil lagu dari playlist Spotify. Set kredensial Spotify dan pastikan playlist publik.');
            }
        }

        // Expand Spotify album to list of track URLs (and collect metadata)
        if (query.includes('spotify.com/album/')) {
            try {
                const token = await getSpotifyToken();
                if (!token) throw new Error('Spotify token unavailable');
                const aid = query.match(/album\/([A-Za-z0-9]+)/)?.[1];
                if (!aid) throw new Error('Invalid Spotify album URL');
                const headers = { Authorization: `Bearer ${token}` };
                const albumResp = await axios.get(`https://api.spotify.com/v1/albums/${aid}`, { headers });
                const albumImages = albumResp.data?.images || [];
                const albumThumb = albumImages.sort((x, y) => (y?.width || 0) - (x?.width || 0))[0]?.url || null;
                const albumName = albumResp.data?.name || 'Spotify Album';
                const albumArtists = Array.isArray(albumResp.data?.artists) ? albumResp.data.artists.map(a => a.name).join(', ') : 'Unknown';
                const albumUrl = albumResp.data?.external_urls?.spotify || query;
                let albumMeta = { name: albumName, owner: albumArtists, url: albumUrl, thumbnail: toSquareThumbnail(albumThumb), total: 0, kind: 'album' };

                let tracks = [];
                let next = `https://api.spotify.com/v1/albums/${aid}/tracks?limit=50`;
                while (next) {
                    const r = await axios.get(next, { headers });
                    const items = r.data?.items || [];
                    for (const t of items) {
                        const url = t.external_urls?.spotify;
                        if (!url) continue;
                        const title = t.name;
                        const authors = Array.isArray(t.artists) ? t.artists.map(a => a.name).join(', ') : 'Unknown';
                        const durationSec = Math.round(((t.duration_ms || 0) / 1000));
                        tracks.push({
                            platform: 'spotify',
                            title,
                            url,
                            duration: durationSec,
                            thumbnail: toSquareThumbnail(albumThumb),
                            author: authors
                        });
                    }
                    next = r.data?.next || null;
                }

                if (tracks.length === 0) throw new Error('Album kosong atau tidak dapat diakses');
                albumMeta.total = tracks.length;
                return { type: 'playlist', items: tracks, playlist: albumMeta };
            } catch (err) {
                console.log('Spotify album expansion failed:', err.message);
                throw new Error('Gagal mengambil lagu dari album Spotify. Set kredensial Spotify dan pastikan album publik.');
            }
        }
        // Check if it's a YouTube URL (use Nekolabs API v5 for metadata + channelTitle)
        if (ytdl.validateURL(query)) {
            try {
                const apiUrl = `https://api.nekolabs.web.id/downloader/youtube/v5?url=${encodeURIComponent(query)}`;
                const resp = await axios.get(apiUrl);
                const ok = resp?.data?.success === true && resp?.data?.result;
                if (!ok) throw new Error('Nekolabs API returned invalid response');
                const result = resp.data.result;

                // duration in seconds from v5: result.lengthSeconds (string/number)
                let durationSec = 0;
                const len = result.lengthSeconds;
                if (typeof len === 'string' || typeof len === 'number') {
                    const n = parseInt(len, 10);
                    if (Number.isFinite(n)) durationSec = n;
                }

                // pick the best available thumbnail (highest width), then convert to 1:1
                let thumbUrl = null;
                if (Array.isArray(result.thumbnail) && result.thumbnail.length > 0) {
                    const sorted = [...result.thumbnail].sort((a, b) => (b?.width || 0) - (a?.width || 0));
                    thumbUrl = sorted[0]?.url || result.thumbnail[0]?.url || null;
                }
                const videoId = result.id || query.match(/[?&]v=([^&]+)/)?.[1];
                if (!thumbUrl && videoId) {
                    thumbUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
                }

                return {
                    title: result.title || 'YouTube Video',
                    url: query,
                    duration: durationSec,
                    thumbnail: toSquareThumbnail(thumbUrl),
                    author: result.channelTitle || 'Unknown'
                };
            } catch (apiErr) {
                console.log('Nekolabs API metadata failed:', apiErr.message);
                // Fallback: basic info from URL
                const videoId = query.match(/[?&]v=([^&]+)/)?.[1];
                return {
                    title: 'YouTube Video',
                    url: query,
                    duration: 0,
                    thumbnail: videoId ? toSquareThumbnail(`https://img.youtube.com/vi/${videoId}/default.jpg`) : null,
                    author: 'Unknown'
                };
            }
        }

        // Check if it's a Spotify URL (use Siputzx API for metadata)
        if (query.includes('spotify.com')) {
            try {
                const apiUrl = `https://api.siputzx.my.id/api/d/spotifyv2?url=${encodeURIComponent(query)}`;
                const resp = await axios.get(apiUrl);
                const ok = resp?.data?.status === true && resp?.data?.data;
                if (!ok) throw new Error('Siputzx API returned invalid response');
                const data = resp.data.data;
                // Fetch duration via Siputzx duration API
                let durationSec = 0;
                try {
                    const durUrl = `https://api.siputzx.my.id/api/d/spotify?url=${encodeURIComponent(query)}`;
                    const durResp = await axios.get(durUrl);
                    const durOk = durResp?.data?.status === true && durResp?.data?.data?.durasi != null;
                    if (durOk) {
                        const raw = durResp.data.data.durasi;
                        const ms = parseInt(String(raw).replace(/[^0-9]/g, ''), 10);
                        if (Number.isFinite(ms) && ms > 0) {
                            durationSec = Math.round(ms / 1000);
                        }
                    }
                } catch (durErr) {
                    console.log('Siputzx API duration failed:', durErr.message);
                }
                return {
                    platform: 'spotify',
                    title: data.songTitle || data.title || 'Spotify Track',
                    url: query,
                    duration: durationSec,
                    thumbnail: data.coverImage || null,
                    author: data.artist || 'Unknown'
                };
            } catch (err) {
                console.log('Siputzx API metadata failed:', err.message);
                return {
                    platform: 'spotify',
                    title: 'Spotify Track',
                    url: query,
                    duration: 0,
                    thumbnail: null,
                    author: 'Unknown'
                };
            }
        }

        // Primary search using play-dl
        try {
            const playdlResults = await playdl.search(query, { limit: 1, source: { youtube: 'video' } });
            if (playdlResults.length > 0) {
                const result = playdlResults[0];
                return {
                    title: result.title,
                    url: result.url,
                    duration: result.durationInSec,
                    thumbnail: toSquareThumbnail(result.thumbnails[0]?.url),
                    author: result.channel.name
                };
            }
        } catch (playdlError) {
            console.log('play-dl search failed:', playdlError.message);
        }

        // Final fallback to ytsr
        try {
            const searchResults = await ytsr(query, { limit: 5 });
            const videos = searchResults.items.filter(item => item.type === 'video');
            
            if (videos.length === 0) {
                throw new Error('No songs found for your query!');
            }

            // Return first result
            const firstVideo = videos[0];
            return {
                title: firstVideo.title,
                url: firstVideo.url,
                duration: firstVideo.duration,
                thumbnail: toSquareThumbnail(firstVideo.bestThumbnail?.url),
                author: firstVideo.author?.name
            };
        } catch (error) {
            console.log('YouTube search failed:', error.message);
            
            // Final fallback: try to construct a basic result from YouTube URL
            if (query.includes('youtube.com/watch?v=')) {
                const videoId = query.split('v=')[1]?.split('&')[0];
                if (videoId) {
                    return {
                        title: 'YouTube Video',
                        url: query,
                        duration: 0,
                        thumbnail: toSquareThumbnail(`https://img.youtube.com/vi/${videoId}/default.jpg`),
                        author: 'Unknown'
                    };
                }
            }
            
            throw new Error(`Search failed: ${error.message}`);
        }
    }

    /**
     * Create audio resource from song info - Enhanced with @zulproject/ytdl as primary
     */
    async createAudioResource(songInfo) {
        try {
            // Stream langsung tanpa cache untuk menekan penggunaan memori

            // Jika ada prefetch direct link yang valid untuk lagu ini, gunakan terlebih dahulu
            try {
                // CARI berdasarkan semua guild yang mungkin; namun prefer berdasarkan guild yang aktif lewat playNext
                // Karena createAudioResource dipanggil dari playNext(guildId), kita akan cek prefetch dari guild aktif
            } catch {}

            // If Spotify URL: gunakan Siputzx API untuk mendapatkan mp3DownloadLink dan stream
            if (songInfo.url && songInfo.url.includes('spotify.com')) {
                try {
                    console.log('Using Siputzx API for Spotify stream');
                    const apiUrl = `https://api.siputzx.my.id/api/d/spotifyv2?url=${encodeURIComponent(songInfo.url)}`;
                    const resp = await axios.get(apiUrl);
                    const ok = resp?.data?.status === true && resp?.data?.data?.mp3DownloadLink;
                    if (!ok) throw new Error('Failed to get mp3DownloadLink from Siputzx API');
                    const directUrl = resp.data.data.mp3DownloadLink;
                    console.log(`[STREAM] Spotify MP3 link for "${songInfo.title}" -> ${directUrl}`);
                    const stream = await axios({ method: 'get', url: directUrl, responseType: 'stream' }).then(r => r.data);

                    return createAudioResource(stream, { inputType: 'arbitrary', inlineVolume: true });
                } catch (spErr) {
                    throw new Error(`Spotify stream gagal: ${spErr.message || spErr}`);
                }
            }

            // Cek prefetch untuk guild jika tersedia
            let prefetch = null;
            // Cari prefetch dengan directUrl untuk lagu yang sama (berdasarkan url)
            for (const [gid, pf] of this.prefetchLinks.entries()) {
                if (pf && pf.url === songInfo.url && (pf.expiresAt || 0) > Date.now() && pf.directUrl) {
                    prefetch = { guildId: gid, directUrl: pf.directUrl };
                    break;
                }
            }

            // Jika prefetch tersedia, langsung gunakan directUrl tanpa memanggil API lagi
            if (prefetch && prefetch.directUrl) {
                try {
                    const stream = await axios({ method: 'get', url: prefetch.directUrl, responseType: 'stream' }).then(r => r.data);
                    // Hapus prefetch setelah dipakai untuk mencegah kebocoran
                    this.prefetchLinks.delete(prefetch.guildId);
                    return createAudioResource(stream, { inputType: 'arbitrary', inlineVolume: true });
                } catch (pfErr) {
                    console.log('Prefetch stream failed, fallback to normal creation:', pfErr.message);
                }
            }

            // Create stream from Nekolabs API (YouTube path)
            let stream;
            let streamSource = 'Nekolabs API';

            try {
                const response = await axios.get(`https://api.nekolabs.web.id/downloader/youtube/v1?url=${encodeURIComponent(songInfo.url)}&format=mp3`);
                if (response.data.success && response.data.result.downloadUrl) {
                    console.log('Successfully got stream from Nekolabs API');
                    console.log(`[STREAM] Nekolabs download link for "${songInfo.title}" -> ${response.data.result.downloadUrl}`);
                    stream = await axios({
                        method: 'get',
                        url: response.data.result.downloadUrl,
                        responseType: 'stream'
                    }).then(response => response.data);
                } else {
                    throw new Error('Failed to get download link from Nekolabs API');
                }
            } catch (apiError) {
                console.log('Nekolabs API failed, trying ytdl-core:', apiError.message);
                streamSource = 'ytdl-core';

                try {
                    console.log(`[STREAM] Using ytdl-core for "${songInfo.title}" -> ${songInfo.url}`);
                    stream = ytdl(songInfo.url, {
                        filter: 'audioonly',
                        quality: 'highestaudio',
                        highWaterMark: 1 << 18,
                        requestOptions: {
                            headers: {
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
                            }
                        }
                    });

                    // Add comprehensive error handling for the stream
                    stream.on('error', (error) => {
                        console.error(`Stream error from ${streamSource}:`, error.message);

                        if (error.message.includes('Could not extract functions')) {
                            console.log('ytdl-core extraction error - this stream will likely fail');
                            // Try to get a new stream from play-dl
                            this.fallbackToPlayDl(songInfo.url).then(fallbackStream => {
                                if (fallbackStream) {
                                    console.log('Successfully switched to play-dl stream');
                                    // Update the current player with fallback stream
                                    const player = this.players.get(songInfo.guildId);
                                    if (player) {
                                        const resource = createAudioResource(fallbackStream, {
                                            inputType: 'arbitrary',
                                            inlineVolume: true
                                        });
                                        player.play(resource);
                                    }
                                }
                            }).catch(fallbackError => {
                                console.error('Fallback to play-dl also failed:', fallbackError.message);
                            });
                        }
                    });

                    // Add timeout for stream validation
                    const streamTimeout = setTimeout(() => {
                        console.log('Stream validation timeout - checking if stream is working');
                        if (stream && stream.readable) {
                            console.log('Stream appears to be readable');
                        } else {
                            console.log('Stream appears to be problematic, will try fallback');
                        }
                    }, 5000);

                    stream.on('readable', () => {
                        clearTimeout(streamTimeout);
                        console.log('Stream is readable and ready');
                    });

                } catch (ytdlError) {
                    console.log('ytdl-core failed during creation, trying play-dl alternative:', ytdlError.message);
                    streamSource = 'play-dl';
                    // Fallback to play-dl
                    try {
                        const playdlStream = await playdl.stream(songInfo.url);
                        console.log(`[STREAM] Using play-dl for "${songInfo.title}" -> ${songInfo.url}`);
                        stream = playdlStream.stream;
                    } catch (playdlError) {
                        throw new Error('Failed to create audio stream from all sources');
                    }
                }
            }

            return createAudioResource(stream, {
                inputType: stream.type || 'arbitrary',
                inlineVolume: true
            });
        } catch (error) {
            throw new Error(`Failed to create audio resource: ${error.message}`);
        }
    }

    /**
     * Prefetch direct stream link for next track to minimize switch delay
     */
    async prefetchNext(guildId) {
        try {
            const guildData = this.getGuildData(guildId);
            const idx = this.currentIndex.get(guildId) || 0;
            const nextIdx = idx + 1;
            if (!guildData.queue || nextIdx >= guildData.queue.length) {
                this.prefetchLinks.delete(guildId);
                return;
            }
            const nextSong = guildData.queue[nextIdx];
            if (!nextSong || !nextSong.url) return;

            const existing = this.prefetchLinks.get(guildId);
            const freshEnough = existing && existing.url === nextSong.url && (existing.expiresAt || 0) > Date.now();
            if (freshEnough) return; // already prefetched

            // Resolve direct URL without opening the audio stream
            if (nextSong.url.includes('spotify.com')) {
                try {
                    const apiUrl = `https://api.siputzx.my.id/api/d/spotifyv2?url=${encodeURIComponent(nextSong.url)}`;
                    const resp = await axios.get(apiUrl);
                    const ok = resp?.data?.status === true && resp?.data?.data?.mp3DownloadLink;
                    if (ok) {
                        const directUrl = resp.data.data.mp3DownloadLink;
                        this.prefetchLinks.set(guildId, {
                            url: nextSong.url,
                            directUrl,
                            expiresAt: Date.now() + (10 * 60 * 1000) // 10 minutes
                        });
                        console.log(`[PREFETCH] Spotify direct link prepared -> ${directUrl}`);
                    }
                } catch (spErr) {
                    console.log('Prefetch Spotify failed:', spErr.message);
                }
            } else {
                try {
                    const response = await axios.get(`https://api.nekolabs.web.id/downloader/youtube/v1?url=${encodeURIComponent(nextSong.url)}&format=mp3`);
                    if (response.data.success && response.data.result.downloadUrl) {
                        const directUrl = response.data.result.downloadUrl;
                        this.prefetchLinks.set(guildId, {
                            url: nextSong.url,
                            directUrl,
                            expiresAt: Date.now() + (10 * 60 * 1000)
                        });
                        console.log(`[PREFETCH] YouTube direct link prepared -> ${directUrl}`);
                    }
                } catch (ytErr) {
                    console.log('Prefetch YouTube failed:', ytErr.message);
                }
            }
        } catch (err) {
            console.log('Prefetch next failed:', err.message);
        }
    }

    /**
     * Fallback method to get stream from play-dl
     */
    async fallbackToPlayDl(url) {
        try {
            const playdlStream = await playdl.stream(url);
            return playdlStream.stream;
        } catch (error) {
            console.error('play-dl fallback failed:', error.message);
            return null;
        }
    }

    /**
     * Play song in voice channel - Enhanced with better error handling
     */
    async play(interaction, query) {
        const guildId = interaction.guild.id;
        
        try {
            // Join voice channel
            const connection = await this.joinChannel(interaction);
            
            // Search for song
            const songOrList = await this.searchSong(query);
            
            // Get guild data
            const guildData = this.getGuildData(guildId);
            const wasEmpty = guildData.queue.length === 0;
            
            // Add to queue
            if (songOrList && songOrList.type === 'playlist') {
                for (const item of songOrList.items) {
                    const enriched = songOrList.playlist ? { ...item, playlist: songOrList.playlist } : item;
                    guildData.queue.push(enriched);
                }
            } else {
                guildData.queue.push(songOrList);
            }
            
            // If queue was empty before adding, start playing now
            if (wasEmpty) {
                // Reset index ke awal
                this.currentIndex.set(guildId, 0);
                try {
                    await this.playNext(guildId);
                } catch (playError) {
                    console.error('Failed to play first song:', playError);
                    // Try direct fallback: gunakan Siputzx untuk Spotify, play-dl untuk lainnya
                    try {
                        console.log('Trying direct fallback for stream creation...');
                        const firstUrl = (songOrList && songOrList.type === 'playlist') ? songOrList.items[0].url : songOrList.url;
                        const currentSongInfo = (songOrList && songOrList.type === 'playlist') ? songOrList.items[0] : songOrList;
                        const isSpotify = firstUrl && firstUrl.includes('spotify.com');

                        let resource;
                        if (isSpotify) {
                            const apiUrl = `https://api.siputzx.my.id/api/d/spotifyv2?url=${encodeURIComponent(firstUrl)}`;
                            const resp = await axios.get(apiUrl);
                            const ok = resp?.data?.status === true && resp?.data?.data?.mp3DownloadLink;
                            if (!ok) throw new Error('Failed to get mp3DownloadLink from Siputzx API');
                            const stream = await axios({ method: 'get', url: resp.data.data.mp3DownloadLink, responseType: 'stream' }).then(r => r.data);
                            console.log(`[DIRECT] Spotify MP3 link used -> ${resp.data.data.mp3DownloadLink}`);
                            resource = createAudioResource(stream, { inputType: 'arbitrary', inlineVolume: true });
                        } else {
                            const playdlStream = await playdl.stream(firstUrl);
                            console.log(`[DIRECT] play-dl stream for -> ${firstUrl}`);
                            resource = createAudioResource(playdlStream.stream, {
                                inputType: 'arbitrary',
                                inlineVolume: true
                            });
                        }
                        
                        // Get or create player
                        let player = this.players.get(guildId);
                        if (!player) {
                            player = createAudioPlayer();
                            this.players.set(guildId, player);
                            connection.subscribe(player);
                            
                            // Handle player events
                            player.on(AudioPlayerStatus.Idle, () => {
                                // If skip manual, cukup playNext, jangan geser index
                                if (this.skipInProgress.get(guildId)) {
                                    this.skipInProgress.delete(guildId);
                                    this.playNext(guildId);
                                    return;
                                }
                                // Normal flow: selesai lagu -> index++ kemudian play next
                                const cur = (this.currentIndex.get(guildId) || 0) + 1;
                                this.currentIndex.set(guildId, cur);
                                this.playNext(guildId);
                            });
                            
                            player.on('error', error => {
                                console.error(`Player error: ${error.message}`);
                                // Error saat mainkan lagu -> loncat ke lagu berikutnya
                                const cur = (this.currentIndex.get(guildId) || 0) + 1;
                                this.currentIndex.set(guildId, cur);
                                this.playNext(guildId);
                            });
                        }
                        
                        // Set volume
                        const volume = this.volume.get(guildId) || 50;
                        resource.volume.setVolume(volume / 100);
                        // Session guard
                        const sessionId = (this.playSession.get(guildId) || 0) + 1;
                        this.playSession.set(guildId, sessionId);
            if (this.playSession.get(guildId) === sessionId) {
                console.log(`[PLAY] Starting playback -> ${currentSongInfo.title} | ${currentSongInfo.url}`);
                player.play(resource);
                this.notifyNowPlaying(guildId, currentSongInfo);
                // Prefetch link untuk lagu berikutnya agar transisi lebih cepat
                this.prefetchNext(guildId).catch(err => console.log('Prefetch schedule failed:', err.message));
            }
        } catch (fallbackError) {
            console.error('Direct fallback also failed:', fallbackError);
            throw new Error('Failed to create audio stream. The song might be unavailable or there might be a temporary issue with YouTube. Please try a different song.');
        }
                }
            }
            
            if (songOrList && songOrList.type === 'playlist') {
                return {
                    type: 'playlist',
                    first: songOrList.items[0],
                    playlist: songOrList.playlist
                };
            }
            return { type: 'song', first: songOrList };
        } catch (error) {
            throw error;
        }
    }

    /**
     * Play next song in queue
     */
    async playNext(guildId) {
        const guildData = this.getGuildData(guildId);
        const queue = guildData.queue;
        let idx = this.currentIndex.get(guildId) || 0;
        
        if (queue.length === 0) {
            // Queue is empty, wait 30 seconds before disconnecting
            setTimeout(() => {
                if (queue.length === 0) {
                    this.stop(guildId);
                }
            }, 30000);
            return;
        }
        // Jika index melebihi panjang queue, anggap selesai
        if (idx >= queue.length) {
            this.stop(guildId);
            return;
        }
        // Increment play session to invalidate any in-flight operations
        const sessionId = (this.playSession.get(guildId) || 0) + 1;
        this.playSession.set(guildId, sessionId);

        const currentSong = queue[idx];
        const connection = this.connections.get(guildId);
        
        if (!connection) {
            throw new Error('Not connected to voice channel');
        }

        try {
            console.log(`[PLAYNEXT] Preparing resource -> ${currentSong.title} | ${currentSong.url}`);
            // Create audio resource
            const resource = await this.createAudioResource(currentSong);
            
            // Set volume
            const volume = this.volume.get(guildId) || 50;
            resource.volume.setVolume(volume / 100);
            
            // Create or get player
            let player = this.players.get(guildId);
            if (!player) {
                player = createAudioPlayer();
                this.players.set(guildId, player);
                connection.subscribe(player);
                
                // Handle player events
                player.on(AudioPlayerStatus.Idle, () => {
                    if (this.skipInProgress.get(guildId)) {
                        this.skipInProgress.delete(guildId);
                        this.playNext(guildId);
                        return;
                    }
                    const cur = (this.currentIndex.get(guildId) || 0) + 1;
                    this.currentIndex.set(guildId, cur);
                    this.playNext(guildId);
                });
                
                player.on('error', error => {
                    console.error(`Player error: ${error.message}`);
                    const cur = (this.currentIndex.get(guildId) || 0) + 1;
                    this.currentIndex.set(guildId, cur);
                    this.playNext(guildId);
                });
            }
            
            // Only play if this session is still current (not skipped/changed)
            if (this.playSession.get(guildId) === sessionId) {
                console.log(`[PLAY] player.play -> ${currentSong.title} | ${currentSong.url}`);
                player.play(resource);
                this.notifyNowPlaying(guildId, currentSong);
                // Jadwalkan prefetch direct link untuk lagu berikutnya
                this.prefetchNext(guildId).catch(err => console.log('Prefetch schedule failed:', err.message));
            } else {
                // Session changed; do not play this stale resource
                return;
            }
        } catch (error) {
            console.error(`Failed to play song: ${error.message}`);
            const cur = (this.currentIndex.get(guildId) || 0) + 1;
            this.currentIndex.set(guildId, cur);
            this.playNext(guildId);
        }
    }

    /**
     * Skip current song
     */
    skip(guildId) {
        const player = this.players.get(guildId);
        if (!player) {
            throw new Error('No music is currently playing');
        }

        // Mark skip in progress to avoid double shift in Idle handler
        this.skipInProgress.set(guildId, true);

        // Geser index ke lagu berikutnya
        const cur = (this.currentIndex.get(guildId) || 0) + 1;
        this.currentIndex.set(guildId, cur);

        // Bump play session to invalidate any stale operations
        this.playSession.set(guildId, (this.playSession.get(guildId) || 0) + 1);

        // Stop current player; Idle handler will detect skipInProgress
        player.stop(true);

        // Immediately start next track
        this.playNext(guildId);
        return true;
    }

    /**
     * Play previous song in queue
     */
    prev(guildId) {
        const player = this.players.get(guildId);
        if (!player) {
            throw new Error('No music is currently playing');
        }

        const cur = (this.currentIndex.get(guildId) || 0) - 1;
        this.currentIndex.set(guildId, Math.max(0, cur));

        // Avoid double index shift in Idle handler
        this.skipInProgress.set(guildId, true);

        // Invalidate any in-flight operations
        this.playSession.set(guildId, (this.playSession.get(guildId) || 0) + 1);

        // Stop and immediately play
        player.stop(true);
        this.playNext(guildId);
        return true;
    }

    /**
     * Pause current playback
     */
    pause(guildId) {
        const player = this.players.get(guildId);
        if (!player) {
            throw new Error('No music is currently playing');
        }
        const ok = player.pause();
        if (!ok) throw new Error('Failed to pause');
        return true;
    }

    /**
     * Resume current playback
     */
    resume(guildId) {
        const player = this.players.get(guildId);
        if (!player) {
            throw new Error('No music is currently playing');
        }
        const ok = player.unpause();
        if (!ok) throw new Error('Failed to resume');
        return true;
    }

    /**
     * Stop playing and clear queue
     */
    stop(guildId) {
        const player = this.players.get(guildId);
        const connection = this.connections.get(guildId);
        
        if (player) {
            player.stop();
            this.players.delete(guildId);
        }
        
        if (connection) {
            connection.destroy();
            this.connections.delete(guildId);
        }
        
        // Clear queue
        this.queue.set(guildId, []);
        this.currentIndex.set(guildId, 0);
    }

    /**
     * Get current queue
     */
    getQueue(guildId) {
        return this.getGuildData(guildId).queue;
    }

    /**
     * Get current index
     */
    getCurrentIndex(guildId) {
        return this.currentIndex.get(guildId) || 0;
    }

    /**
     * Get current song (based on index)
     */
    getCurrentSong(guildId) {
        const q = this.getQueue(guildId);
        const idx = this.getCurrentIndex(guildId);
        if (!q || q.length === 0) return null;
        if (idx < 0 || idx >= q.length) return null;
        return q[idx];
    }

    /**
     * Set volume
     */
    setVolume(guildId, volume) {
        if (volume < 1 || volume > 100) {
            throw new Error('Volume must be between 1 and 100');
        }
        
        this.volume.set(guildId, volume);
        
        // Update current player volume
        const player = this.players.get(guildId);
        if (player && player.state.resource && player.state.resource.volume) {
            player.state.resource.volume.setVolume(volume / 100);
        }
        
        return volume;
    }

    /**
     * Get current volume
     */
    getVolume(guildId) {
        return this.volume.get(guildId) || 50;
    }

    /**
     * Cleanup guild data
     */
    cleanup(guildId) {
        this.queue.delete(guildId);
        this.connections.delete(guildId);
        this.players.delete(guildId);
        this.volume.delete(guildId);
        this.textChannels.delete(guildId);
        this.playSession.delete(guildId);
        this.skipInProgress.delete(guildId);
        this.currentIndex.delete(guildId);
        this.nowPlayingMessageId.delete(guildId);
        this.prefetchLinks.delete(guildId);
    }

}

/**
 * Helper: send Now Playing notification with control buttons
 */
MusicPlayer.prototype.notifyNowPlaying = function (guildId, song) {
    const channel = this.textChannels.get(guildId);
    if (!channel || !song) return;

    const sEmoji = '<:Spotify:1436624971961995264>';
    const yEmoji = '<:Youtube:1436625942079340584>';
    const platformEmoji = (url) => {
        if (!url) return '';
        const u = url.toLowerCase();
        if (u.includes('spotify.com')) return sEmoji;
        if (u.includes('youtube.com') || u.includes('youtu.be')) return yEmoji;
        return '';
    };
    const formatDuration = (seconds) => {
        if (!seconds || isNaN(seconds) || seconds <= 0) return '0:00';
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = seconds % 60;
        return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
    };

    const embed = {
        color: 0x00ff00,
        title: '🎵 Now Playing',
        description: `${platformEmoji(song.url)} **[${song.title}](${song.url})**`,
        fields: [
            { name: 'Artist', value: song.author || 'Unknown', inline: true },
            { name: 'Duration', value: formatDuration(song.duration) || 'Unknown', inline: true },
            { name: 'Volume', value: `${this.getVolume(guildId)}%`, inline: true }
        ],
        thumbnail: { url: song.thumbnail || 'https://via.placeholder.com/150' },
        timestamp: new Date().toISOString()
    };

    // Hapus field Playlist/Creator/Tracks sesuai permintaan

    // Stream Link removed per request; do not expose direct URLs in embeds

    const curIdx = this.getCurrentIndex(guildId);
    const controlsRow1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('music-prev').setLabel('Prev').setStyle(ButtonStyle.Secondary).setEmoji('⏮️').setDisabled(curIdx <= 0),
        new ButtonBuilder().setCustomId('music-toggle').setLabel('Play/Pause').setStyle(ButtonStyle.Success).setEmoji('⏯️'),
        new ButtonBuilder().setCustomId('music-next').setLabel('Next').setStyle(ButtonStyle.Primary).setEmoji('⏭️')
    );
    const controlsRow2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('music-vol-down').setLabel('Vol -').setStyle(ButtonStyle.Secondary).setEmoji('🔉'),
        new ButtonBuilder().setCustomId('music-vol-up').setLabel('Vol +').setStyle(ButtonStyle.Secondary).setEmoji('🔊'),
        new ButtonBuilder().setCustomId('music-queue').setLabel('Queue').setStyle(ButtonStyle.Secondary).setEmoji('📋')
    );

    const lastMsgId = this.nowPlayingMessageId.get(guildId);
    if (lastMsgId) {
        channel.messages.fetch(lastMsgId).then(msg => {
            return msg.edit({ embeds: [embed], components: [controlsRow1, controlsRow2] });
        }).catch(() => {
            channel.send({ embeds: [embed], components: [controlsRow1, controlsRow2] })
                .then(sent => this.nowPlayingMessageId.set(guildId, sent.id))
                .catch(() => {});
        });
    } else {
        channel.send({ embeds: [embed], components: [controlsRow1, controlsRow2] })
            .then(sent => this.nowPlayingMessageId.set(guildId, sent.id))
            .catch(() => {});
    }
};

module.exports = new MusicPlayer();