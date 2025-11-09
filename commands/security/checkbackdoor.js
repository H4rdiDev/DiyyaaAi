const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const axios = require('axios');
const crypto = require('crypto');

const MAX_BYTES = 10 * 1024 * 1024; // process up to 10MB

// more specific regex-based detectors to reduce false positives
const INDICATOR_REGEX = [
  { name: 'Base64 blob', re: /[A-Za-z0-9+\/]{80,}={0,2}/ },
  { name: 'PowerShell download/exec', re: /\b(powershell\s+(-nop|-noni|-w hidden)|iwr\s+|invoke-expression)\b/i },
  { name: 'Windows API dangerous', re: /\b(CreateRemoteThread|VirtualAlloc|WriteProcessMemory|LoadLibrary|GetProcAddress|WinExec|ShellExecute)\b/i },
  { name: 'Downloader APIs', re: /\b(DownloadFile|DownloadString|WebClient|URLDownloadToFile|WebRequest|WebClient)\b/i },
  { name: 'Command exec', re: /\b(cmd\.exe|cmd\s*\/c|sh\s+-c|exec\(|spawn\()/i },
  { name: 'Reverse shell socket', re: /\b(socket\.(connect|tcp)|require\(['"]socket['"]\)|tcp\.connect)\b/i },
  { name: 'Scheduler abuse', re: /\b(schtasks|at\s+\d|cron\s+-|systemctl\s+enable)\b/i },
  { name: 'Obfuscation function', re: /\b(base64_decode|FromBase64String|atob|btoa|fromcharcode)\b/i },
  { name: 'C2 token', re: /\b(c2|command-and-control|beacon|implant|meterpreter)\b/i },
];

// helper URL checks for previous code compatibility (kept minimal)
const { URL } = require('url');

const NEKO_AI_URL = 'https://api.nekolabs.web.id/ai/gpt/5';

// call Neko API with simple retry/backoff
async function nekoAiAnalyze(prompt, maxAttempts = 4) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const resp = await axios.get(NEKO_AI_URL, {
        params: { text: prompt },
        timeout: 15000,
      });
      if (resp && resp.data && resp.data.success && typeof resp.data.result === 'string') {
        return resp.data.result;
      }
      throw new Error('Neko AI returned invalid response');
    } catch (err) {
      const status = err?.response?.status;
      if (status === 429) {
        const waitMs = Math.min(15000, 1000 * Math.pow(2, attempt));
        await new Promise(r => setTimeout(r, waitMs));
        continue;
      }
      throw err;
    }
  }
  return null;
}

function printableStrings(buf, minLen = 5) {
  const s = buf.toString('latin1');
  const re = new RegExp(`[\\x20-\\x7E]{${minLen},}`, 'g');
  return s.match(re) || [];
}

// small helpers for embed field sizing
function trunc(s, n) { return s.length > n ? s.slice(0, n - 3) + '...' : s; }
function chunkStringByLen(str, maxLen) {
  const parts = [];
  let cur = '';
  for (const line of str.split('\n')) {
    if ((cur + '\n' + line).length > maxLen) {
      if (cur) parts.push(cur);
      cur = line;
    } else {
      cur = cur ? cur + '\n' + line : line;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

// simple AI cache and per-user cooldown to reduce external calls
const AI_CACHE_TTL = 1000 * 60 * 60 * 24; // 24h cache per file
const aiCache = new Map(); // key: sha256 -> { result: {verdict,confidence,reason}, ts }
const USER_COOLDOWN_MS = 1000 * 20; // 20s per user
const userCooldown = new Map(); // key: userId -> ts

module.exports = {
  data: new SlashCommandBuilder()
    .setName('checkbackdoor')
    .setDescription('Heuristic backdoor scan for an attached file. AI analysis via GPT-5 available.')
    .addAttachmentOption(opt => opt.setName('file').setDescription('Attachment to analyze').setRequired(true)),
  async execute(interaction) {
    const attachment = interaction.options.getAttachment('file');
    if (!attachment) return interaction.reply({ content: 'No file provided.' });

    await interaction.deferReply(); // public

    try {
      const resp = await axios.get(attachment.url, { responseType: 'arraybuffer', maxContentLength: MAX_BYTES + 1 });
      let buffer = Buffer.from(resp.data);
      if (buffer.length === 0) return interaction.editReply({ content: 'Downloaded file is empty.' });

      const truncated = buffer.length > MAX_BYTES;
      if (truncated) buffer = buffer.slice(0, MAX_BYTES);

      const md5 = crypto.createHash('md5').update(buffer).digest('hex');
      const sha1 = crypto.createHash('sha1').update(buffer).digest('hex');
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

      const isPE = buffer.slice(0, 2).toString() === 'MZ';
      const isELF = buffer.slice(0, 4).toString() === '\x7fELF';
      const isZip = buffer.slice(0,4).toString('hex') === '504b0304';

      const strs = printableStrings(buffer, 5);
      const joined = strs.join('\n');

      const found = [];
      const samples = [];

      const isLikelyGuid = (s) => /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-/.test(s);

      for (const r of INDICATOR_REGEX) {
        for (const s of strs) {
          if (isLikelyGuid(s)) continue;
          try {
            if (r.re.test(s)) {
              found.push(r.name);
              samples.push(s.length > 200 ? s.slice(0, 197) + '...' : s);
              break;
            }
          } catch (e) {}
        }
      }

      const urlRegex = /\bhttps?:\/\/[^\s'"]{10,}\b/ig;
      function isRobloxHost(host) {
        return /(^|\.)roblox\.com$|(^|\.)rbxcdn\.com$|(^|\.)robloxlibrary\.appspot\.com$/.test(host);
      }
      function isSuspiciousUrlString(s) {
        try {
          const u = new URL(s);
          if (isRobloxHost(u.hostname)) return false;
          const ext = (u.pathname.split('.').pop() || '').toLowerCase();
          const downloadExts = new Set(['exe','zip','dll','scr','msi','apk','jar','bat','ps1','sh','tar','gz']);
          if (downloadExts.has(ext)) return true;
          if ((u.pathname && u.pathname.length > 60) || (u.search && u.search.length > 0)) return true;
          return false;
        } catch (e) {
          return false;
        }
      }

      for (const s of strs) {
        const matches = s.match(urlRegex);
        if (!matches) continue;
        for (const m of matches) {
          if (isSuspiciousUrlString(m)) {
            found.push('Downloader URL');
            if (samples.length < 12) samples.push(m);
          }
        }
      }

      const peApis = ['CreateRemoteThread','VirtualAlloc','WriteProcessMemory','LoadLibrary','GetProcAddress','WinExec','ShellExecute'];
      for (const api of peApis) {
        if (joined.toLowerCase().includes(api.toLowerCase())) {
          found.push('Windows API: ' + api);
          if (samples.length < 12) {
            const hit = strs.find(s => s.toLowerCase().includes(api.toLowerCase()));
            if (hit) samples.push(hit.length > 200 ? hit.slice(0,197) + '...' : hit);
          }
        }
      }

      const embed = new EmbedBuilder()
        .setTitle('Backdoor Heuristic Scan Result')
        .setDescription(`File: **${attachment.name || 'attachment'}**${truncated ? ' (analyzed first 10MB)' : ''}`)
        .setColor(found.length ? 0xED4245 : 0x57F287)
        .setTimestamp()
        .addFields(
          { name: 'Type Hints', value: `${isPE ? 'PE (Windows EXE/DLL)' : isELF ? 'ELF (Linux binary)' : isZip ? 'ZIP/Archive' : 'Unknown/Script/Other'}`, inline: true },
          { name: 'Indicators Found', value: `${found.length}`, inline: true },
          { name: 'Hashes', value: `MD5: \`${md5}\`\nSHA1: \`${sha1}\`\nSHA256: \`${sha256}\``, inline: false }
        )
        .setFooter({ text: '@Diyy4a' });

      if (found.length) embed.addFields({ name: 'Detectors', value: trunc([...new Set(found)].slice(0,12).join(', '), 1024) });

      if (samples.length) {
        const sampleLines = samples.slice(0, 12).map(s => `\`${trunc(s.replace(/\r?\n/g, ' '), 200)}\``).join('\n');
        if (sampleLines.length <= 1024) {
          embed.addFields({ name: 'Sample matches', value: sampleLines });
        } else {
          const chunks = chunkStringByLen(sampleLines, 1024);
          for (let i = 0; i < chunks.length; i++) {
            embed.addFields({ name: i === 0 ? 'Sample matches' : `Sample matches (cont. ${i})`, value: trunc(chunks[i], 1024) });
          }
        }
      }

      // AI-assisted analysis using Neko API (if available) with caching and cooldown
      const cacheEntry = aiCache.get(sha256);
      if (cacheEntry && Date.now() - cacheEntry.ts < AI_CACHE_TTL) {
        embed.addFields({ name: 'AI Analysis (cached)', value: `Verdict: **${cacheEntry.result.verdict}** — Confidence: ${(cacheEntry.result.confidence*100).toFixed(0)}%\n${cacheEntry.result.reason}` });
      } else {
        const last = userCooldown.get(interaction.user.id) || 0;
        if (Date.now() - last < USER_COOLDOWN_MS) {
          embed.addFields({ name: 'AI Analysis', value: 'AI temporarily skipped due to per-user cooldown. Try again in a few seconds.' });
        } else {
          userCooldown.set(interaction.user.id, Date.now());
          try {
            const aiContext = [
              `Filename: ${attachment.name || 'unknown'}`,
              `TypeHint: ${isPE ? 'PE' : isELF ? 'ELF' : isZip ? 'ZIP' : 'Script/Other'}`,
              `DetectorsTriggered: ${[...new Set(found)].slice(0,6).join(', ') || 'none'}`,
              `SampleLines:`,
              ...samples.slice(0,6).map(s => s.replace(/\r?\n|\`/g, ' ')),
              `Hashes: sha256=${sha256}, sha1=${sha1}, md5=${md5}`,
              `Instruction: Provide a short JSON with fields: verdict (malicious|suspicious|benign|unknown), confidence (0-1), reason (short). Output JSON only.`
            ].join('\n');

            const aiText = await nekoAiAnalyze(aiContext);
            if (!aiText) {
              embed.addFields({ name: 'AI Analysis', value: 'AI unavailable or rate-limited. Try again later.' });
            } else {
              let aiJson = null;
              try { aiJson = JSON.parse(aiText); } catch (e) {
                const m = aiText && aiText.match(/\{[\s\S]*\}/);
                if (m) aiJson = JSON.parse(m[0]);
              }
              if (aiJson) {
                const result = { verdict: aiJson.verdict||'unknown', confidence: aiJson.confidence||0, reason: aiJson.reason||'' };
                aiCache.set(sha256, { result, ts: Date.now() });
                embed.addFields({ name: 'AI Analysis', value: `Verdict: **${result.verdict}** — Confidence: ${(result.confidence*100).toFixed(0)}%\n${result.reason}` });
              } else {
                embed.addFields({ name: 'AI Analysis (raw)', value: trunc(aiText, 1024) });
              }
            }
          } catch (e) {
            console.error('[checkbackdoor][AI] error', e);
            embed.addFields({ name: 'AI Analysis', value: 'AI analysis failed (see bot logs).' });
          }
        }
      }

      const verdict = (found.length) ? 'Possible backdoor indicators found — manual analysis recommended.' : 'No obvious backdoor indicators found (heuristic).';
      embed.addFields({ name: 'Verdict', value: verdict });

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error('[checkbackdoor] error', err);
      try { await interaction.editReply({ content: 'Error during analysis. Check bot logs.' }); } catch {}
    }
  }
};