import type { Metadata, Viewport } from 'next';
import { Cinzel, Hind_Siliguri, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { ThemedToaster } from '@/components/kit/ThemedToaster';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { BRAND_NAME } from '@/lib/brand';
import { SITE_DESCRIPTION, SITE_KEYWORDS, SITE_TITLE, SITE_URL } from '@/lib/seo';

const jakarta = Plus_Jakarta_Sans({ variable: '--font-jakarta', subsets: ['latin'], display: 'swap' });
const cinzel = Cinzel({ variable: '--font-cinzel', subsets: ['latin'], weight: ['400', '700'], display: 'swap' });
const hind = Hind_Siliguri({
  variable: '--font-hind',
  subsets: ['bengali', 'latin'],
  weight: ['400', '600', '700'],
  display: 'swap',
});
const mono = JetBrains_Mono({ variable: '--font-jetbrains', subsets: ['latin'], display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_TITLE} | ${BRAND_NAME}`, template: `%s · ${BRAND_NAME}` },
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  applicationName: BRAND_NAME,
  openGraph: { type: 'website', siteName: BRAND_NAME, title: BRAND_NAME, description: SITE_DESCRIPTION, url: '/' },
};

export const viewport: Viewport = {
  // Lets the bottom nav sit above the iPhone home bar (env(safe-area-inset-*)).
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#060709' },
    { media: '(prefers-color-scheme: light)', color: '#e4e4e7' },
  ],
};

/*
 * Runs before first paint so nothing flashes in the wrong theme, accent or
 * text size. Dark is the default, as in the study-table design.
 */
const bootScript = `(function(){try{
var r=document.documentElement;var t=localStorage.getItem('theme');
r.classList.toggle('dark',t?t==='dark':true);
var a=localStorage.getItem('accent');if(a)r.dataset.accent=a;
var s=Number(localStorage.getItem('fontScale'));if(s>=0.84&&s<=1.36)r.style.setProperty('--font-scale',String(s));
}catch(e){document.documentElement.classList.add('dark');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${jakarta.variable} ${cinzel.variable} ${hind.variable} ${mono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body className="min-h-dvh">
        <AuthProvider>{children}</AuthProvider>
        <ThemedToaster />
      </body>
    </html>
  );
}
