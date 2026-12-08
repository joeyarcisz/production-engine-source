export const metadata = {
  title: "Document",
  robots: { index: false, follow: false },
};

export default function PublicDocumentLayout({ children }: { children: React.ReactNode }) {
  return children;
}
