export function isArticleTooOld(publishedAt,maxAgeDays,now=Date.now()) {
  if(!maxAgeDays || !publishedAt)return false;
  const timestamp=Date.parse(publishedAt);
  return Number.isFinite(timestamp) && timestamp < now-maxAgeDays*86400000;
}
