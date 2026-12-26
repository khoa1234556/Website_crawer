import './style.css';
import ThemeProvider from './theme-provider';
export const metadata = { title: 'Market News Crawler', description: 'Theo dõi tin thị trường' };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="vi"><body><ThemeProvider/>{children}</body></html>; }
