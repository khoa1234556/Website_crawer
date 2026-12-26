import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { canonicalUrl } from './rss.mjs';

export function parseArticle(html, url) {
  // JSDOM defaults to scripts disabled and does not load subresources.
  const dom=new JSDOM(html,{url});
  try {
    const doc=dom.window.document;
    const published=doc.querySelector('meta[property="article:published_time"], meta[name="datePublished"]')?.getAttribute('content');
    const parsed=published ? new Date(published) : null;
    const article=new Readability(doc).parse();
    const content=article?.textContent?.replace(/\s+/gu,' ').trim();
    if(!article || !content || content.length < 100) throw new Error('Không trích xuất được nội dung công khai. Trang có thể yêu cầu đăng nhập, CAPTCHA hoặc paywall; hãy chọn RSS/API chính thức nếu có.');
    return {url:canonicalUrl(url),title:article.title?.trim() || '(Không có tiêu đề)',content,contentKind:'full',publishedAt:parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null,externalId:null};
  } finally { dom.window.close(); }
}
