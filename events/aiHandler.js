const { Events, AttachmentBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');
const configPath = path.join(__dirname, '..', 'aiConfig.json');

// 🔹 Fungsi untuk membagi pesan panjang tanpa memotong blok kode
function splitMessageSafe(text, maxLength = 2000) {
  const chunks = [];
  let currentChunk = '';
  let insideCodeBlock = false;

  const lines = text.split('\n');
  for (const line of lines) {
    // Cek pembuka/penutup code block
    if (line.trim().startsWith('```')) {
      insideCodeBlock = !insideCodeBlock; // toggle
    }

    // Jika menambahkan baris ini melebihi batas
    if ((currentChunk + '\n' + line).length > maxLength) {
      if (insideCodeBlock) {
        // Tutup code block sebelum split
        currentChunk += '\n```';
        chunks.push(currentChunk);
        // Buka ulang di chunk baru
        currentChunk = '```\n' + line;
      } else {
        chunks.push(currentChunk);
        currentChunk = line;
      }
    } else {
      currentChunk += (currentChunk ? '\n' : '') + line;
    }
  }

  if (currentChunk) chunks.push(currentChunk);

  // Jika chunk terakhir masih di dalam code block, tutup
  if (insideCodeBlock && !chunks[chunks.length - 1].endsWith('```')) {
    chunks[chunks.length - 1] += '\n```';
  }

  return chunks;
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message) {
    // Abaikan pesan bot dan DM
    if (message.author.bot || !message.guildId) return;

    // Baca konfigurasi
    let configs = {};
    try {
      if (fs.existsSync(configPath)) {
        configs = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      }
    } catch (err) {
      console.error('[AiHandler] failed to read config', err);
      return;
    }

    const guildConfig = configs[message.guildId];
    if (!guildConfig || guildConfig.channelId !== message.channelId) return;

    // Proses pesan Ai channel
    const prompt = message.content.trim();
    if (!prompt) return;

    // Balas dengan "Processing..." terlebih dahulu
    const processingMsg = await message.reply('<a:Loading:1331187721074507786> Processing...');

    try {
      // Cek apakah ada lampiran gambar
      let imageUrl = '';
      if (message.attachments.size > 0) {
        const attachment = message.attachments.first();
        if (attachment.contentType && attachment.contentType.startsWith('image/')) {
          imageUrl = attachment.url;
        }
      }

      // STEP 1: Analisis intent
      const intentPrompt = `Analyze this user message and determine the intent. Reply ONLY with ONE word:
- Reply "GENERATE" if user is REQUESTING/ASKING you to generate/create/make a NEW image (not just asking if you can)
- Reply "EDIT" if user is REQUESTING/ASKING you to edit/modify/change an EXISTING image (they must have attached an image, not just asking if you can)
- Reply "CHAT" for normal conversation, questions, or if user is just asking about capabilities

Important: If user is only ASKING whether you can do something (e.g., "can you make?", "bisa buatin?"), reply with "CHAT", not GENERATE or EDIT.

User message: "${prompt}"
Has attached image: ${imageUrl ? 'Yes' : 'No'}

Reply with ONE word only (GENERATE, EDIT, or CHAT):`;

      const encodedIntentPrompt = encodeURIComponent(intentPrompt);
      const sessionId = message.author.id;
      const intentApiUrl = `https://api.nekolabs.web.id/ai/gpt/5?text=${encodedIntentPrompt}&sessionId=${sessionId}_intent`;

      console.log('[AiHandler] Analyzing intent for user:', message.author.tag);

      const intentResponse = await fetch(intentApiUrl);
      const intentData = await intentResponse.json();

      if (!intentData.success || !intentData.result) {
        await processingMsg.edit('❌ Gagal menganalisis permintaan.');
        return;
      }

      const intent = intentData.result.trim().toUpperCase();
      console.log('[AiHandler] Detected intent:', intent);

      // ================================
      //  MODE EDIT GAMBAR
      // ================================
      if (intent.includes('EDIT')) {
        if (!imageUrl) {
          await processingMsg.edit('❌ Untuk edit gambar, kamu harus upload gambar terlebih dahulu!');
          return;
        }

        console.log('[AiHandler] Image Edit mode for user:', message.author.tag);
        
        const encodedPrompt = encodeURIComponent(prompt);
        const encodedImage = encodeURIComponent(imageUrl);
        const apiUrl = `https://api.nekolabs.web.id/ai/qwen/image-edit?prompt=${encodedPrompt}&imageUrl=${encodedImage}`;

        const response = await fetch(apiUrl);
        const data = await response.json();
        
        if (!data.success || !data.result) {
          console.error('[AiHandler] Image Edit failed:', data);
          await processingMsg.edit('❌ Gagal mengedit gambar. Coba lagi nanti.');
          return;
        }

        // Kirim hasil edit
        const imageResponse = await fetch(data.result);
        const imageBuffer = await imageResponse.arrayBuffer();
        const attachment = new AttachmentBuilder(Buffer.from(imageBuffer), { 
          name: 'edited-image.webp' 
        });

        await processingMsg.delete();
        await message.reply({ 
          content: `<:verify:1332787891826458751> Gambar berhasil diedit!`,
          files: [attachment]
        });

        console.log('[AiHandler] Image edit success');
        return;
      }

      // ================================
      //  MODE GENERATE GAMBAR
      // ================================
      if (intent.includes('GENERATE')) {
        console.log('[AiHandler] Image Generate mode for user:', message.author.tag);
        
        // Tentukan rasio terbaik
        const ratioPrompt = `Based on this image generation request, what aspect ratio should be used?
Reply with ONLY ONE of these options:
- 1:1 (square, default)
- 16:9 (landscape/widescreen)
- 9:16 (portrait/vertical)
- 4:3 (standard landscape)
- 3:4 (standard portrait)

User request: "${prompt}"

Reply with ONLY the ratio (e.g., "16:9"):`;

        const encodedRatioPrompt = encodeURIComponent(ratioPrompt);
        const ratioApiUrl = `https://api.nekolabs.web.id/ai/gpt/5?text=${encodedRatioPrompt}&sessionId=${sessionId}_ratio`;

        const ratioResponse = await fetch(ratioApiUrl);
        const ratioData = await ratioResponse.json();

        let ratio = '1:1'; // default
        if (ratioData.success && ratioData.result) {
          const detectedRatio = ratioData.result.trim();
          if (/^\d+:\d+$/.test(detectedRatio)) {
            ratio = detectedRatio;
          }
        }

        console.log('[AiHandler] Selected ratio:', ratio);

        const encodedPrompt = encodeURIComponent(prompt);
        const apiUrl = `https://api.nekolabs.web.id/ai/qwen/image?prompt=${encodedPrompt}&ratio=${ratio}`;

        const response = await fetch(apiUrl);
        const data = await response.json();
        
        if (!data.success || !data.result) {
          console.error('[AiHandler] Image Gen failed:', data);
          await processingMsg.edit('❌ Gagal membuat gambar. Coba lagi nanti.');
          return;
        }

        // Kirim hasil generate
        const imageResponse = await fetch(data.result);
        const imageBuffer = await imageResponse.arrayBuffer();
        const attachment = new AttachmentBuilder(Buffer.from(imageBuffer), { 
          name: 'generated-image.webp' 
        });

        await processingMsg.delete();
        await message.reply({ 
          content: `<:verify:1332787891826458751> Gambar berhasil dibuat! (${ratio})`,
          files: [attachment]
        });

        console.log('[AiHandler] Image generation success');
        return;
      }

      // ================================
      //  MODE CHAT NORMAL
      // ================================
      const systemPrompt = `You are Diyyaa AI version 1.4.0, a helpful AI assistant created by Diyy4a. 
When users ask about your name, identity, or who you are, introduce yourself as "Diyyaa AI" or "Diyyaa AI versi 1.4.0".
Always be friendly, helpful, and conversational in Bahasa Indonesia or English based on user's language.

IMPORTANT: When providing code examples, ALWAYS use proper markdown code blocks with language syntax:
\`\`\`javascript
// your code here
\`\`\`

\`\`\`python
# your code here
\`\`\`

\`\`\`lua
-- your code here
\`\`\`

Use the appropriate language identifier (javascript, python, lua, java, cpp, html, css, sql, bash, etc.) for syntax highlighting.`;

      const fullPrompt = `${systemPrompt}

User: ${prompt}`;

      const encodedPrompt = encodeURIComponent(fullPrompt);
      const encodedImage = imageUrl ? encodeURIComponent(imageUrl) : '';
      
      let apiUrl = `https://api.nekolabs.web.id/ai/gpt/5?text=${encodedPrompt}&sessionId=${sessionId}`;
      if (encodedImage) {
        apiUrl += `&imageUrl=${encodedImage}`;
      }

      console.log('[AiHandler] Calling Ai API for user:', message.author.tag);

      const response = await fetch(apiUrl);
      const data = await response.json();

      if (data.success && data.result) {
        await processingMsg.delete();

        const result = data.result;
        const chunks = splitMessageSafe(result); // gunakan fungsi baru

        await message.reply(chunks[0]);
        for (let i = 1; i < chunks.length; i++) {
          await message.channel.send(chunks[i]);
        }
      } else {
        await processingMsg.edit('❌ Maaf, terjadi kesalahan saat memproses pesan.');
      }
    } catch (err) {
      console.error('[AiHandler] API error:', err);
      try {
        await processingMsg.edit('❌ Gagal menghubungi API AI. Coba lagi nanti.');
      } catch {
        await message.reply('❌ Gagal menghubungi API AI. Coba lagi nanti.');
      }
    }
  },
};
