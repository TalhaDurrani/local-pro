import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/context/AppContext';
import { Toaster } from '@/components/ui/toaster';
import SiteFooter from '@/components/layout/SiteFooter';

export const metadata: Metadata = {
  title: 'ProLocal',
  description: 'Connect with local professionals for all your service needs.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>

      <body className="font-body antialiased transition-colors duration-300">
        <AppProvider>
          {children}
          <SiteFooter />
          <Toaster />
        </AppProvider>
      </body>
    </html>
  );
}
