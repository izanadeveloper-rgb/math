import { handle } from '../lib/store.js';

const CHANNEL_HANDLE = '@sheriforansamath';
const CHANNEL_URL = `https://www.youtube.com/${CHANNEL_HANDLE}`;

const decodeXml = value => value
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'");

const channelIdFromHtml = html => {
  const match = html.match(/(?:"channelId"|\"externalId\")\s*:\s*"(UC[\w-]+)"/)
    || html.match(/<meta[^>]+itemprop=["']channelId["'][^>]+content=["'](UC[\w-]+)["']/i)
    || html.match(/youtube\.com\/channel\/(UC[\w-]+)/i)
    || html.match(/\/channel\/(UC[\w-]+)/i)
    || html.match(/(?:^|["/])(UC[\w-]{20,})(?:["/]|$)/);
  return match?.[1] || null;
};

const resolveChannelId = async () => {
  if (process.env.YOUTUBE_CHANNEL_ID) return process.env.YOUTUBE_CHANNEL_ID;
  const response = await fetch(CHANNEL_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MathPlatform/1.0)' },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('تعذر فتح قناة يوتيوب');
  const channelId = channelIdFromHtml(await response.text());
  if (!channelId) throw new Error('تعذر تحديد قناة يوتيوب');
  return channelId;
};

const parseFeed = xml => {
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
  return entries.slice(0, 12).map(match => {
    const entry = match[1];
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = entry.match(/<title>([^]*?)<\/title>/)?.[1];
    const published = entry.match(/<published>([^<]+)<\/published>/)?.[1];
    if (!id || !title) return null;
    return {
      id,
      title: decodeXml(title),
      published: published || null,
      url: `https://www.youtube.com/watch?v=${id}`
    };
  }).filter(Boolean);
};

export default handle(async (_req, res) => {
  try {
    const channelId = await resolveChannelId();
    const response = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MathPlatform/1.0)' },
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error('تعذر تحميل فيديوهات القناة');
    const videos = parseFeed(await response.text());
    res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
    return res.status(200).json({ channelUrl: CHANNEL_URL, videos });
  } catch (error) {
    return res.status(502).json({
      error: 'تعذر تحميل فيديوهات القناة حاليًا',
      channelUrl: CHANNEL_URL
    });
  }
});
