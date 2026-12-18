export interface SeoPageConfig {
  title: string;
  description: string;
  path?: string;
}

const DEFAULT_DESCRIPTION =
  'Send end-to-end encrypted messages, studio voice notes, HD video calls, broadcast channels, and in-chat payments across desktop and mobile with CipherLine.';

export function syncDocumentSeo(config: SeoPageConfig): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const origin = window.location.origin.replace(/\/+$/, '');
  const cleanPath = config.path ?? window.location.pathname;
  const canonicalUrl = `${origin}${cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`}`;
  const ogImageUrl = `${origin}/og-image.jpg`;

  document.title = config.title;

  const ensureMeta = (attr: 'name' | 'property', key: string, content: string) => {
    let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.content = content;
  };

  let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = canonicalUrl;

  const desc = config.description || DEFAULT_DESCRIPTION;
  ensureMeta('name', 'description', desc);
  ensureMeta('property', 'og:title', config.title);
  ensureMeta('property', 'og:description', desc);
  ensureMeta('property', 'og:url', canonicalUrl);
  ensureMeta('property', 'og:image', ogImageUrl);
  ensureMeta('name', 'twitter:title', config.title);
  ensureMeta('name', 'twitter:description', desc);
  ensureMeta('name', 'twitter:image', ogImageUrl);
}
