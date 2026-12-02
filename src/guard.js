// Input and network safety: SSRF guard, platform-host refusal, bot-check detection.
import dns from 'node:dns/promises';
import net from 'node:net';

// Hosts for platform content: social networks, video platforms, AI chat apps, search engines.
const BLOCKED_DOMAINS = [
    // social networks
    'facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'twitter.com', 'x.com', 't.co', 'linkedin.com', 'tiktok.com',
    'reddit.com', 'pinterest.com', 'snapchat.com', 'threads.net', 'threads.com', 'tumblr.com', 'vk.com', 'weibo.com',
    'telegram.org', 't.me', 'whatsapp.com', 'discord.com', 'discord.gg', 'bsky.app', 'mastodon.social', 'quora.com',
    // video platforms
    'youtube.com', 'youtu.be', 'youtube-nocookie.com', 'vimeo.com', 'twitch.tv', 'dailymotion.com', 'bilibili.com', 'rumble.com',
    // AI chat apps
    'chatgpt.com', 'openai.com', 'claude.ai', 'gemini.google.com', 'bard.google.com', 'perplexity.ai', 'copilot.microsoft.com',
    'character.ai', 'grok.com', 'chat.deepseek.com', 'poe.com', 'you.com', 'meta.ai',
    // search engines (whole host)
    'duckduckgo.com', 'bing.com', 'baidu.com', 'yandex.com', 'yandex.ru', 'search.brave.com', 'ecosia.org', 'startpage.com',
    'search.yahoo.com', 'naver.com', 'ask.com',
];
// Search-result pages on hosts that also serve ordinary pages.
const SEARCH_PATHS = [
    { host: /(^|\.)google\.[a-z.]+$/, path: /^\/(search|images|maps\/search|webhp)/ },
    { host: /(^|\.)google\.[a-z.]+$/, path: /^\/$/, query: /(^|&)q=/ },
    { host: /(^|\.)yahoo\.com$/, path: /^\/search/ },
    { host: /(^|\.)amazon\.[a-z.]+$/, path: /^\/s$/ },
];

export function hostBlocked(hostname) {
    const h = hostname.toLowerCase().replace(/\.$/, '');
    return BLOCKED_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

function ipv4Private(ip) {
    const p = ip.split('.').map(Number);
    const [a, b] = p;
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 0) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))
        || a >= 224;
}

const TEST_LOCAL = process.env.DOCTEXT_ALLOW_LOCAL === '1'; // set only by tests/run_tests.js, never on the platform
export function ipPrivate(ip) {
    if (TEST_LOCAL && (ip === '127.0.0.1' || ip === '::1')) return false;
    if (net.isIPv4(ip)) return ipv4Private(ip);
    if (net.isIPv6(ip)) {
        const l = ip.toLowerCase();
        if (l === '::' || l === '::1') return true;
        const mapped = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (mapped) return ipv4Private(mapped[1]);
        const mappedHex = l.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
        if (mappedHex) {
            const n = (parseInt(mappedHex[1], 16) << 16) | parseInt(mappedHex[2], 16);
            return ipv4Private([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
        }
        return /^(fc|fd|fe[89ab]|ff)/.test(l) || l.startsWith('64:ff9b') || l.startsWith('2002:') || l.startsWith('fec0');
    }
    return true; // not an IP at all: refuse
}

const dnsCache = new Map();
/** Returns null if the host is allowed, or a reason string. Resolves DNS so a public name pointing at a private IP is refused. */
export async function checkHostResolves(hostname) {
    const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (dnsCache.has(h)) return dnsCache.get(h);
    let reason = null;
    if (TEST_LOCAL && (h === 'localhost' || h === '127.0.0.1')) reason = null;
    else if (net.isIP(h)) {
        if (ipPrivate(h)) reason = 'address is on a private, loopback, link-local or reserved network';
    } else if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || !h.includes('.')) {
        reason = 'host name is local or internal';
    } else {
        try {
            const addrs = await dns.lookup(h, { all: true, verbatim: true });
            if (!addrs.length) reason = 'host name does not resolve';
            else if (addrs.some((a) => ipPrivate(a.address))) reason = 'host name resolves to a private or reserved address';
        } catch (e) {
            reason = `host name does not resolve (${e.code || 'DNS error'})`;
        }
    }
    dnsCache.set(h, reason);
    return reason;
}

/** Static checks on a URL string, before any network. Returns { url } or { error }. */
export function parseInputUrl(raw) {
    let s = typeof raw === 'string' ? raw : raw?.url;
    if (typeof s !== 'string' || !s.trim()) return { error: 'empty or missing url' };
    s = s.trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`; // allow bare domains
    let u;
    try { u = new URL(s); } catch { return { error: 'not a valid web address' }; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: `scheme ${u.protocol} is not allowed, only http and https` };
    if (u.username || u.password) return { error: 'addresses with a user name or password are not allowed' };
    if (hostBlocked(u.hostname)) return { error: 'this host belongs to a social network, video platform, search engine or AI chat app, which this Actor does not read' };
    for (const sp of SEARCH_PATHS) {
        if (sp.host.test(u.hostname) && sp.path.test(u.pathname) && (!sp.query || sp.query.test(u.search.slice(1)))) {
            return { error: 'search-result pages are not read' };
        }
    }
    return { url: u.toString() };
}

const BLOCK_TITLE = /(just a moment|attention required|access denied|are you a robot|robot check|human verification|verify (that )?you are (a )?human|security check|captcha|pardon our interruption|request blocked|you have been blocked|ddos protection|checking your browser|bot detection|unusual traffic|page not available in your)/i;
const BLOCK_BODY = /(verify you are human|checking if the site connection is secure|enable javascript and cookies to continue|complete the security check|are you a human|unusual traffic from your computer|access to this page has been denied|this site is protected by recaptcha|press (&|and) hold|why have i been blocked|performing security verification)/i;
/** Detect an interstitial bot-check or block page from status, title and visible text. */
export function looksBlocked({ httpStatus, title, bodyText, hasChallengeFrame }) {
    if (hasChallengeFrame) return 'a captcha or challenge frame is showing';
    const t = (title || '').trim();
    const b = (bodyText || '').slice(0, 3000);
    const shortPage = b.replace(/\s+/g, ' ').length < 900;
    if (BLOCK_TITLE.test(t) && (shortPage || [403, 429, 503].includes(httpStatus))) return `bot check page ("${t.slice(0, 60)}")`;
    if (shortPage && BLOCK_BODY.test(b)) return 'bot check page';
    if ([403, 429].includes(httpStatus)) return `the site refused the visit (HTTP ${httpStatus})`;
    if (httpStatus === 503 && BLOCK_BODY.test(b)) return 'bot check page (HTTP 503)';
    return null;
}

/** DNS lookup for the HTTP client itself: the address that gets connected to is the address that was checked (closes DNS rebinding). */
export function guardedLookup(hostname, options, cb) {
    dns.lookup(hostname, { ...options, all: true, verbatim: true }).then((addrs) => {
        if (!addrs.length) return cb(new Error('host name does not resolve'));
        if (addrs.some((a) => ipPrivate(a.address))) return cb(new Error('host name resolves to a private or reserved address'));
        return options.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
    }, cb);
}
