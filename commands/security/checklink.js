const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const axios = require('axios');

const VT_API_KEY = process.env.VT_API_KEY;
const VT_BASE = 'https://www.virustotal.com/api/v3';

function trunc(s, n = 1024) { return s.length > n ? s.slice(0, n - 3) + '...' : s; }
function base64url(s) { return Buffer.from(s).toString('base64url'); }
function isIpHost(host) { return /^[0-9.]+$/.test(host) || /^[0-9a-f:.]+$/.test(host); }
function hasPunycode(host) { return host.startsWith('xn--') || host.includes('.xn--'); }
const suspiciousTlds = new Set(['zip','review','top','link','tk','ml','ga','cf','gq']);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('checklink')
    .setDescription('Check a URL for suspicious traits and VirusTotal (if configured).')
    .addStringOption(opt => opt.setName('url').setDescription('URL to check').setRequired(true)),
  async execute(interaction) {
    const raw = interaction.options.getString('url');
    await interaction.deferReply(); // public

    // basic normalization
    let url;
    try {
      url = raw.trim();
      if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
      new URL(url); // validate
    } catch {
      return interaction.editReply({ content: 'Invalid URL.' });
    }

    const infoEmbed = new EmbedBuilder()
      .setTitle('Link Check')
      .setDescription(trunc(url, 2000))
      .setTimestamp()
      .setFooter({ text: '@Diyy4a' });

    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase();
      const path = u.pathname + (u.search || '');
      const verdicts = [];
      const findings = [];

      // heuristics
      if (isIpHost(host)) { findings.push('Host is IP address'); verdicts.push('suspicious'); }
      if (hasPunycode(host)) { findings.push('Punycode / IDN present'); verdicts.push('suspicious'); }
      const tld = host.split('.').pop();
      if (suspiciousTlds.has(tld)) { findings.push(`Suspicious TLD: .${tld}`); verdicts.push('suspicious'); }
      if (url.includes('@')) { findings.push('Contains @ (possible credential or redirect trick)'); verdicts.push('suspicious'); }
      if (decodeURIComponent(path).length > path.length + 50) { findings.push('Long-encoded path (possible obfuscation)'); verdicts.push('suspicious'); }
      const ext = (path.split('.').pop() || '').toLowerCase();
      const execExts = new Set(['exe','zip','rar','dll','scr','msi','apk','bat','ps1','jar']);
      if (execExts.has(ext)) { findings.push(`Direct download-ish extension: .${ext}`); verdicts.push('suspicious'); }
      if (host.split('.').some(part => part.length > 63)) { findings.push('Very long subdomain label'); verdicts.push('suspicious'); }
      if (host.length > 253 || url.length > 2000) { findings.push('Very long host/url'); verdicts.push('suspicious'); }

      infoEmbed.addFields(
        { name: 'Host', value: host, inline: true },
        { name: 'Path', value: trunc(path || '/', 1024), inline: true },
        { name: 'Heuristic hits', value: findings.length ? trunc(findings.join('\n'), 1024) : 'None', inline: false }
      );

      // VirusTotal lookup if configured
      if (VT_API_KEY) {
        try {
          // try fetch existing report by url id
          const urlId = base64url(url);
          let vtReport = null;
          try {
            const r = await axios.get(`${VT_BASE}/urls/${urlId}`, { headers: { 'x-apikey': VT_API_KEY } });
            vtReport = r.data?.data?.attributes;
          } catch (e) {
            if (!(e.response && e.response.status === 404)) throw e;
          }

          // if no report, submit URL for analysis (and poll)
          if (!vtReport) {
            const formBody = `url=${encodeURIComponent(url)}`;
            const post = await axios.post(`${VT_BASE}/urls`, formBody, {
              headers: { 'x-apikey': VT_API_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
            });
            const analysisId = post?.data?.data?.id;
            if (analysisId) {
              // poll analysis
              const maxAttempts = 8;
              for (let i = 0; i < maxAttempts; i++) {
                await new Promise(r => setTimeout(r, 2000));
                try {
                  const a = await axios.get(`${VT_BASE}/analyses/${analysisId}`, { headers: { 'x-apikey': VT_API_KEY } });
                  const status = a?.data?.data?.attributes?.status;
                  if (status === 'completed') break;
                } catch {}
              }
            }
            // try get url report now
            try {
              const r2 = await axios.get(`${VT_BASE}/urls/${urlId}`, { headers: { 'x-apikey': VT_API_KEY } });
              vtReport = r2.data?.data?.attributes;
            } catch (e) {
              // ignore
            }
          }

          if (vtReport) {
            const stats = vtReport.last_analysis_stats || {};
            const total = Object.values(stats).reduce((a,b)=>a+b,0);
            const malicious = stats.malicious || 0;
            const suspicious = stats.suspicious || 0;
            infoEmbed.addFields(
              { name: 'VirusTotal — engines', value: `Malicious: ${malicious}\nSuspicious: ${suspicious}\nTotal engines: ${total}`, inline: false }
            );
            if (malicious > 0 || suspicious > 0) verdicts.push('malicious');
          } else {
            infoEmbed.addFields({ name: 'VirusTotal', value: 'No report available / analysis pending', inline: false });
          }
        } catch (e) {
          console.error('[checklink][VT]', e?.response?.data || e?.message || e);
          infoEmbed.addFields({ name: 'VirusTotal', value: 'Lookup failed (check VT_API_KEY / rate limit).', inline: false });
        }
      } else {
        infoEmbed.addFields({ name: 'VirusTotal', value: 'VT_API_KEY not configured; skipped.', inline: false });
      }

      // final verdict
      let final = 'benign';
      if (verdicts.includes('malicious')) final = 'malicious';
      else if (verdicts.includes('suspicious')) final = 'suspicious';
      infoEmbed.setColor(final === 'malicious' ? 0xED4245 : final === 'suspicious' ? 0xFAA61A : 0x57F287);
      infoEmbed.addFields({ name: 'Quick Verdict', value: final, inline: true });

      return interaction.editReply({ embeds: [infoEmbed] });
    } catch (err) {
      console.error('[checklink] error', err);
      return interaction.editReply({ content: 'Error checking link. See bot logs.' });
    }
  }
};