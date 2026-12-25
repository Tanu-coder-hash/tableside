import type { Metadata } from 'next';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/fraunces/wght-italic.css';
import './globals.css';
export const metadata: Metadata = {
  title: 'TableSide • Dine in',
  description:
    'Explore the menu, order from your table and follow your meal from kitchen to table.',
  icons: { icon: '/mark.svg' },
};
export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
